package com.hub.repository;

import com.hub.model.ContaBancaria;

import java.math.BigDecimal;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

// Corrigido: era JpaRepository<ContaBancaria, Integer> — trocado para Long
// pois o campo `conta` é Long, evitando overflow e erros de tipo.
@Repository
public interface ContaBancariaRepository extends JpaRepository<ContaBancaria, Long> {

    @Query("SELECT c.conta FROM ContaBancaria c WHERE c.userId = :userId")
    Long findContaByUserId(@Param("userId") String userId);

    @Query("SELECT c.saldo FROM ContaBancaria c WHERE c.userId = :userId")
    BigDecimal findSaldoByUserId(@Param("userId") String userId);
}