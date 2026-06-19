package com.hub;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class AguiBankApplication {

    public static void main(String[] args) {
        SpringApplication.run(AguiBankApplication.class, args);

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("\n===========================================");
            System.out.println("  Encerrando AguiBank Server...");
            System.out.println("===========================================");
        }));
    }
}