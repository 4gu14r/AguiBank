package com.hub.service;

import com.hub.model.ContaBancaria;
import com.hub.model.Transacao;
import com.hub.model.Transacao.TipoTransacao;
import com.hub.repository.ContaBancariaRepository;
import com.hub.repository.TransacaoRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;

@Service
public class TransacaoService {

    @Autowired
    private TransacaoRepository transacaoRepository;

    @Autowired
    private ContaBancariaRepository contaBancariaRepository;

    // =========================================================
    //  EXTRATO
    // =========================================================

    public List<Transacao> extratoBancario(Long contaId) {
        List<Transacao> transacoes =
                transacaoRepository.findByContaOrigemContaOrderByDataHoraCriacaoDesc(contaId);
        if (transacoes.isEmpty()) {
            throw new RuntimeException("Nenhuma transação encontrada para a conta " + contaId + ".");
        }
        return transacoes;
    }

    // =========================================================
    //  SAQUE
    // =========================================================

    @Transactional
    public BigDecimal realizarSaque(String userId, BigDecimal valor) {
        ContaBancaria conta = buscarContaPorUserId(userId);

        if (conta.getSaldo().compareTo(valor) < 0) {
            throw new RuntimeException("Saldo insuficiente.");
        }

        BigDecimal novoSaldo = conta.getSaldo().subtract(valor);
        conta.setSaldo(novoSaldo);
        contaBancariaRepository.save(conta);

        Transacao t = new Transacao(conta, null, valor, TipoTransacao.SAQUE, "Saque via terminal");
        t.setSaldoAtual(novoSaldo);
        transacaoRepository.save(t);

        return novoSaldo;
    }

    // =========================================================
    //  DEPÓSITO
    // =========================================================

    @Transactional
    public BigDecimal realizarDeposito(String userId, BigDecimal valor) {
        ContaBancaria conta = buscarContaPorUserId(userId);

        BigDecimal novoSaldo = conta.getSaldo().add(valor);
        conta.setSaldo(novoSaldo);
        contaBancariaRepository.save(conta);

        Transacao t = new Transacao(conta, null, valor, TipoTransacao.DEPOSITO, "Depósito via terminal");
        t.setSaldoAtual(novoSaldo);
        transacaoRepository.save(t);

        return novoSaldo;
    }

    // =========================================================
    //  TRANSFERÊNCIA
    // =========================================================

    @Transactional
    public BigDecimal realizarTransferencia(String userId, Long contaDestinoId, BigDecimal valor) {
        ContaBancaria origem = buscarContaPorUserId(userId);

        if (origem.getConta().equals(contaDestinoId)) {
            throw new RuntimeException("Não é possível transferir para a mesma conta.");
        }

        if (origem.getSaldo().compareTo(valor) < 0) {
            throw new RuntimeException("Saldo insuficiente.");
        }

        // Agora o repository usa Long — sem Math.toIntExact
        ContaBancaria destino = contaBancariaRepository.findById(contaDestinoId)
                .orElseThrow(() -> new RuntimeException("Conta destino não encontrada."));

        BigDecimal novoSaldoOrigem = origem.getSaldo().subtract(valor);
        origem.setSaldo(novoSaldoOrigem);
        contaBancariaRepository.save(origem);

        destino.setSaldo(destino.getSaldo().add(valor));
        contaBancariaRepository.save(destino);

        Transacao t = new Transacao(origem, destino, valor, TipoTransacao.TRANSFERENCIA,
                "Transferência para conta " + contaDestinoId);
        t.setSaldoAtual(novoSaldoOrigem);
        transacaoRepository.save(t);

        return novoSaldoOrigem;
    }

    // =========================================================
    //  UTILITÁRIO INTERNO
    // =========================================================

    private ContaBancaria buscarContaPorUserId(String userId) {
        Long contaId = contaBancariaRepository.findContaByUserId(userId);
        if (contaId == null) {
            throw new RuntimeException("Conta bancária não encontrada para o usuário.");
        }
        return contaBancariaRepository.findById(contaId)
                .orElseThrow(() -> new RuntimeException("Conta bancária não encontrada."));
    }
}