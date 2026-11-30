package com.petcare.enterprise.identity.infrastructure.persistence;

import com.petcare.enterprise.identity.application.TwoFactorRepository;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcTwoFactorRepositoryAdapter implements TwoFactorRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcTwoFactorRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<TwoFactorState> findState(UUID tenantId, UUID userId) {
        List<TwoFactorState> rows = jdbc.query("""
                SELECT two_factor_enabled,
                       two_factor_secret_encrypted,
                       two_factor_pending_secret_encrypted,
                       two_factor_last_used_step,
                       two_factor_failed_attempts,
                       two_factor_locked_until,
                       two_factor_enabled_at
                  FROM users
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId),
                (rs, rowNum) -> new TwoFactorState(
                        rs.getBoolean("two_factor_enabled"),
                        rs.getString("two_factor_secret_encrypted"),
                        rs.getString("two_factor_pending_secret_encrypted"),
                        rs.getObject("two_factor_last_used_step") == null ? null : rs.getLong("two_factor_last_used_step"),
                        rs.getInt("two_factor_failed_attempts"),
                        toInstant(rs.getTimestamp("two_factor_locked_until")),
                        toInstant(rs.getTimestamp("two_factor_enabled_at"))));
        return rows.stream().findFirst();
    }

    @Override
    public void savePendingSecret(UUID tenantId, UUID userId, String encryptedPendingSecret) {
        jdbc.update("""
                UPDATE users
                   SET two_factor_pending_secret_encrypted = :secret
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId, "secret", encryptedPendingSecret));
    }

    @Override
    public void enableTwoFactor(
            UUID tenantId,
            UUID userId,
            String encryptedSecret,
            long lastUsedStep,
            Instant enabledAt,
            List<String> recoveryCodeHashes) {
        jdbc.update("""
                UPDATE users
                   SET two_factor_enabled = true,
                       two_factor_secret_encrypted = :secret,
                       two_factor_pending_secret_encrypted = NULL,
                       two_factor_last_used_step = :step,
                       two_factor_failed_attempts = 0,
                       two_factor_locked_until = NULL,
                       two_factor_enabled_at = :enabledAt
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId)
                        .addValue("userId", userId)
                        .addValue("secret", encryptedSecret)
                        .addValue("step", lastUsedStep)
                        .addValue("enabledAt", Timestamp.from(enabledAt)));

        jdbc.update("""
                DELETE FROM user_recovery_codes
                 WHERE tenant_id = :tenantId
                   AND user_id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId));

        for (String hash : recoveryCodeHashes) {
            jdbc.update("""
                    INSERT INTO user_recovery_codes (id, tenant_id, user_id, code_hash, created_at)
                    VALUES (:id, :tenantId, :userId, :codeHash, :createdAt)
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", UUID.randomUUID())
                            .addValue("tenantId", tenantId)
                            .addValue("userId", userId)
                            .addValue("codeHash", hash)
                            .addValue("createdAt", Timestamp.from(enabledAt)));
        }
    }

    @Override
    public void disableTwoFactor(UUID tenantId, UUID userId) {
        jdbc.update("""
                UPDATE users
                   SET two_factor_enabled = false,
                       two_factor_secret_encrypted = NULL,
                       two_factor_pending_secret_encrypted = NULL,
                       two_factor_last_used_step = NULL,
                       two_factor_failed_attempts = 0,
                       two_factor_locked_until = NULL,
                       two_factor_enabled_at = NULL
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId));

        jdbc.update("""
                DELETE FROM user_recovery_codes
                 WHERE tenant_id = :tenantId
                   AND user_id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId));
    }

    @Override
    public void recordTotpSuccess(UUID tenantId, UUID userId, long matchedStep) {
        jdbc.update("""
                UPDATE users
                   SET two_factor_last_used_step = :step,
                       two_factor_failed_attempts = 0,
                       two_factor_locked_until = NULL
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                Map.of("tenantId", tenantId, "userId", userId, "step", matchedStep));
    }

    @Override
    public List<RecoveryCodeEntry> findUnusedRecoveryCodes(UUID tenantId, UUID userId) {
        return jdbc.query("""
                SELECT id, code_hash
                  FROM user_recovery_codes
                 WHERE tenant_id = :tenantId
                   AND user_id = :userId
                   AND used_at IS NULL
                """,
                Map.of("tenantId", tenantId, "userId", userId),
                (rs, rowNum) -> new RecoveryCodeEntry(
                        UUID.fromString(rs.getString("id")),
                        rs.getString("code_hash")));
    }

    @Override
    public boolean markRecoveryCodeUsed(UUID tenantId, UUID userId, UUID codeId, Instant usedAt) {
        int updated = jdbc.update("""
                UPDATE user_recovery_codes
                   SET used_at = :usedAt
                 WHERE id = :id
                   AND tenant_id = :tenantId
                   AND user_id = :userId
                   AND used_at IS NULL
                """,
                new MapSqlParameterSource()
                        .addValue("id", codeId)
                        .addValue("tenantId", tenantId)
                        .addValue("userId", userId)
                        .addValue("usedAt", Timestamp.from(usedAt)));
        if (updated == 1) {
            jdbc.update("""
                    UPDATE users
                       SET two_factor_failed_attempts = 0,
                           two_factor_locked_until = NULL
                     WHERE tenant_id = :tenantId
                       AND id = :userId
                    """,
                    Map.of("tenantId", tenantId, "userId", userId));
            return true;
        }
        return false;
    }

    @Override
    public void recordFailedAttempt(UUID tenantId, UUID userId, int nextAttempts, Instant lockedUntil) {
        jdbc.update("""
                UPDATE users
                   SET two_factor_failed_attempts = :attempts,
                       two_factor_locked_until = :lockedUntil
                 WHERE tenant_id = :tenantId
                   AND id = :userId
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId)
                        .addValue("userId", userId)
                        .addValue("attempts", nextAttempts)
                        .addValue("lockedUntil", lockedUntil == null ? null : Timestamp.from(lockedUntil)));
    }

    @Override
    public int countUnusedRecoveryCodes(UUID tenantId, UUID userId) {
        Integer count = jdbc.queryForObject("""
                SELECT count(*)
                  FROM user_recovery_codes
                 WHERE tenant_id = :tenantId
                   AND user_id = :userId
                   AND used_at IS NULL
                """,
                Map.of("tenantId", tenantId, "userId", userId),
                Integer.class);
        return count == null ? 0 : count;
    }

    private static Instant toInstant(Timestamp ts) {
        return ts == null ? null : ts.toInstant();
    }
}
