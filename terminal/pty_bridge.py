#!/usr/bin/env python3
"""Small PTY adapter with a line-framed JSON control channel.

stdin: JSON lines (input / resize / close)
stdout: JSON lines (output / exit)
The user's terminal bytes are transported as base64 so ANSI and UTF-8 bytes
are preserved exactly between the TLS socket and the pseudo-terminal.
"""
import base64
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import time

node_executable, cli_path, project_root = sys.argv[1:4]
columns = max(20, min(500, int(os.environ.get("FINTERM_COLUMNS", "100"))))
rows = max(8, min(200, int(os.environ.get("FINTERM_ROWS", "32"))))

def send_message(message):
    sys.stdout.write(json.dumps(message, separators=(",", ":")) + "\n")
    sys.stdout.flush()

def resize_terminal(fd, width, height):
    width = max(20, min(500, int(width)))
    height = max(8, min(200, int(height)))
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", height, width, 0, 0))

master_fd, slave_fd = pty.openpty()
resize_terminal(slave_fd, columns, rows)

child_pid = os.fork()
if child_pid == 0:
    try:
        os.close(master_fd)
        os.setsid()
        fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
        for descriptor in (0, 1, 2):
            os.dup2(slave_fd, descriptor)
        if slave_fd > 2:
            os.close(slave_fd)
        os.chdir(project_root)
        child_env = os.environ.copy()
        child_env["COLUMNS"] = str(columns)
        child_env["LINES"] = str(rows)
        os.execvpe(node_executable, [node_executable, cli_path], child_env)
    except BaseException as error:
        os.write(2, ("Unable to start FinTerm: " + str(error) + "\r\n").encode())
        os._exit(127)

os.close(slave_fd)
sys.stdin = sys.stdin.detach()
stopping = False

def request_stop(_signum, _frame):
    global stopping
    stopping = True

signal.signal(signal.SIGTERM, request_stop)
signal.signal(signal.SIGHUP, request_stop)

try:
    while not stopping:
        readable, _, _ = select.select([master_fd, sys.stdin], [], [], 0.25)

        if master_fd in readable:
            try:
                data = os.read(master_fd, 65536)
            except OSError:
                data = b""
            if not data:
                break
            send_message({"type": "output", "data": base64.b64encode(data).decode("ascii")})

        if sys.stdin in readable:
            line = sys.stdin.readline()
            if not line:
                stopping = True
                break
            try:
                message = json.loads(line)
            except (ValueError, UnicodeDecodeError):
                continue

            kind = message.get("type")
            if kind == "input":
                try:
                    payload = base64.b64decode(message.get("data", ""), validate=True)
                    if payload:
                        os.write(master_fd, payload)
                except (ValueError, OSError):
                    pass
            elif kind == "resize":
                try:
                    width = int(message.get("cols", columns))
                    height = int(message.get("rows", rows))
                    resize_terminal(master_fd, width, height)
                    try:
                        os.killpg(child_pid, signal.SIGWINCH)
                    except ProcessLookupError:
                        pass
                except (TypeError, ValueError, OSError):
                    pass
            elif kind == "close":
                stopping = True
                break

        try:
            waited_pid, status = os.waitpid(child_pid, os.WNOHANG)
        except ChildProcessError:
            break
        if waited_pid == child_pid:
            code = os.waitstatus_to_exitcode(status)
            send_message({"type": "exit", "code": code})
            break
finally:
    try:
        os.close(master_fd)
    except OSError:
        pass
    try:
        os.killpg(child_pid, signal.SIGHUP)
    except ProcessLookupError:
        pass
    try:
        waited_pid, _ = os.waitpid(child_pid, os.WNOHANG)
        if waited_pid == 0:
            time.sleep(0.2)
            try:
                os.killpg(child_pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            os.waitpid(child_pid, 0)
    except ChildProcessError:
        pass
