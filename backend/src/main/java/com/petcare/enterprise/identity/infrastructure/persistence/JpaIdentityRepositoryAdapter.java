package com.petcare.enterprise.identity.infrastructure.persistence;

import com.petcare.enterprise.identity.application.BootstrapIdentity;
import com.petcare.enterprise.identity.application.BootstrapIdentityResult;
import com.petcare.enterprise.identity.application.IdentityRepository;
import com.petcare.enterprise.identity.application.LoginIdentity;
import com.petcare.enterprise.identity.domain.EmailAddress;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Repository;

@Repository
class JpaIdentityRepositoryAdapter implements IdentityRepository {

    private static final String ADMINISTRATOR_ROLE = "ADMINISTRADOR";

    private final SpringDataUserRepository users;
    private final SpringDataRoleRepository roles;
    private final SpringDataPermissionRepository permissions;
    private final EntityManager entityManager;

    JpaIdentityRepositoryAdapter(
            SpringDataUserRepository users,
            SpringDataRoleRepository roles,
            SpringDataPermissionRepository permissions,
            EntityManager entityManager) {
        this.users = users;
        this.roles = roles;
        this.permissions = permissions;
        this.entityManager = entityManager;
    }

    @Override
    public Optional<LoginIdentity> findForLogin(UUID tenantId, EmailAddress email) {
        return users.findByTenantIdAndEmail(tenantId, email.value())
                .map(user -> new LoginIdentity(
                        user.toDomain(),
                        users.findPrimaryBranchId(tenantId, user.id()).orElse(null)));
    }

    @Override
    public Set<String> findEffectiveAuthorities(UUID tenantId, UUID userId) {
        return new LinkedHashSet<>(users.findEffectiveAuthorities(tenantId, userId));
    }

    @Override
    public void updateLastAccess(UUID tenantId, UUID userId, Instant lastAccessAt) {
        if (users.updateLastAccess(tenantId, userId, lastAccessAt) != 1) {
            throw new IllegalStateException("Authenticated user no longer exists");
        }
    }

    @Override
    @SuppressWarnings("unchecked")
    public Optional<UserProfileData> findUserProfile(UUID tenantId, UUID userId) {
        return users.findByTenantIdAndId(tenantId, userId)
                .map(user -> {
                    java.util.List<Object[]> mediaRows = entityManager.createNativeQuery(
                                    """
                                    SELECT cover_preset,
                                           avatar_storage_key IS NOT NULL,
                                           cover_storage_key IS NOT NULL
                                      FROM users
                                     WHERE tenant_id = :tenantId AND id = :userId
                                    """)
                            .setParameter("tenantId", tenantId)
                            .setParameter("userId", userId)
                            .getResultList();
                    String cover = "azul-petcare";
                    boolean hasAvatar = false;
                    boolean hasCustomCover = false;
                    if (!mediaRows.isEmpty()) {
                        Object[] row = mediaRows.get(0);
                        if (row[0] != null) {
                            cover = row[0].toString();
                        }
                        hasAvatar = Boolean.TRUE.equals(row[1]);
                        hasCustomCover = Boolean.TRUE.equals(row[2]);
                    }
                    return new UserProfileData(
                            user.toDomain().firstName(),
                            user.toDomain().lastName(),
                            user.toDomain().email().value(),
                            users.findRoleNames(tenantId, userId),
                            cover,
                            hasAvatar,
                            hasCustomCover);
                });
    }

    @Override
    public int updateOwnCoverPreset(UUID tenantId, UUID userId, String coverPreset) {
        return entityManager.createNativeQuery(
                        """
                        UPDATE users
                           SET cover_preset = :coverPreset,
                               cover_storage_key = NULL,
                               cover_content_type = NULL
                         WHERE tenant_id = :tenantId AND id = :userId
                        """)
                .setParameter("coverPreset", coverPreset)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    @Override
    @SuppressWarnings("unchecked")
    public Optional<StoredAccountMedia> findOwnMedia(UUID tenantId, UUID userId, AccountMediaKind kind) {
        String sql = switch (kind) {
            case AVATAR -> """
                    SELECT avatar_storage_key, avatar_content_type
                      FROM users
                     WHERE tenant_id = :tenantId AND id = :userId AND avatar_storage_key IS NOT NULL
                    """;
            case COVER -> """
                    SELECT cover_storage_key, cover_content_type
                      FROM users
                     WHERE tenant_id = :tenantId AND id = :userId AND cover_storage_key IS NOT NULL
                    """;
        };
        java.util.List<Object[]> rows = entityManager.createNativeQuery(sql)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .getResultList();
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Object[] row = rows.get(0);
        if (row[0] == null || row[1] == null) {
            return Optional.empty();
        }
        return Optional.of(new StoredAccountMedia(row[0].toString(), row[1].toString()));
    }

    @Override
    public int updateOwnAvatar(UUID tenantId, UUID userId, String storageKey, String contentType) {
        return entityManager.createNativeQuery(
                        """
                        UPDATE users
                           SET avatar_storage_key = :storageKey,
                               avatar_content_type = :contentType
                         WHERE tenant_id = :tenantId AND id = :userId
                        """)
                .setParameter("storageKey", storageKey)
                .setParameter("contentType", contentType)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    @Override
    public int clearOwnAvatar(UUID tenantId, UUID userId) {
        return entityManager.createNativeQuery(
                        """
                        UPDATE users
                           SET avatar_storage_key = NULL,
                               avatar_content_type = NULL
                         WHERE tenant_id = :tenantId AND id = :userId
                        """)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    @Override
    public int updateOwnCustomCover(UUID tenantId, UUID userId, String storageKey, String contentType) {
        return entityManager.createNativeQuery(
                        """
                        UPDATE users
                           SET cover_storage_key = :storageKey,
                               cover_content_type = :contentType
                         WHERE tenant_id = :tenantId AND id = :userId
                        """)
                .setParameter("storageKey", storageKey)
                .setParameter("contentType", contentType)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    @Override
    public int clearOwnCover(UUID tenantId, UUID userId) {
        return entityManager.createNativeQuery(
                        """
                        UPDATE users
                           SET cover_storage_key = NULL,
                               cover_content_type = NULL,
                               cover_preset = 'azul-petcare'
                         WHERE tenant_id = :tenantId AND id = :userId
                        """)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    @Override
    public Optional<SelfUserCredentials> findSelfCredentials(UUID tenantId, UUID userId) {
        return users.findByTenantIdAndId(tenantId, userId)
                .map(entity -> {
                    var domain = entity.toDomain();
                    return new SelfUserCredentials(
                            domain.id(),
                            domain.tenantId(),
                            domain.firstName(),
                            domain.lastName(),
                            domain.email().value(),
                            domain.passwordHash());
                });
    }

    @Override
    public int updateOwnProfile(UUID tenantId, UUID userId, String firstName, String lastName, Instant updatedAt) {
        return users.updateOwnProfile(tenantId, userId, firstName, lastName);
    }

    @Override
    public int updateOwnPasswordHash(UUID tenantId, UUID userId, String passwordHash, Instant updatedAt) {
        return users.updateOwnPasswordHash(tenantId, userId, passwordHash);
    }

    @Override
    @SuppressWarnings("unchecked")
    public java.util.List<SecurityActivityEvent> findRecentSecurityActivity(UUID tenantId, UUID userId, int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 50));
        java.util.List<Object[]> rows = entityManager.createNativeQuery("""
                SELECT event_type, occurred_at FROM (
                    SELECT 'LOGIN_SUCCESS' AS event_type, occurred_at
                      FROM authentication_events
                     WHERE tenant_id = :tenantId
                       AND user_id = :userId
                       AND result = 'SUCCESS'
                    UNION ALL
                    SELECT action AS event_type, occurred_at
                      FROM audit_entries
                     WHERE tenant_id = :tenantId
                       AND entity_type = 'USER'
                       AND entity_id = :userId
                       AND action IN (
                           'OWN_PROFILE_UPDATED',
                           'OWN_PASSWORD_CHANGED',
                           'TWO_FACTOR_ENABLED',
                           'TWO_FACTOR_DISABLED'
                       )
                ) activity
                ORDER BY occurred_at DESC
                LIMIT :limit
                """)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .setParameter("limit", safeLimit)
                .getResultList();

        java.util.List<SecurityActivityEvent> events = new java.util.ArrayList<>(rows.size());
        for (Object[] row : rows) {
            String eventType = String.valueOf(row[0]);
            Instant occurredAt = toInstant(row[1]);
            events.add(new SecurityActivityEvent(eventType, occurredAt));
        }
        return java.util.List.copyOf(events);
    }

    private static Instant toInstant(Object value) {
        if (value instanceof Instant instant) {
            return instant;
        }
        if (value instanceof java.sql.Timestamp timestamp) {
            return timestamp.toInstant();
        }
        if (value instanceof java.time.OffsetDateTime offsetDateTime) {
            return offsetDateTime.toInstant();
        }
        return Instant.parse(String.valueOf(value));
    }

    @Override
    public BootstrapIdentityResult ensureBootstrapIdentity(BootstrapIdentity command) {
        PermissionJpaEntity dashboard = permissions.findByCode(PermissionJpaEntity.DASHBOARD_VIEW)
                .orElseGet(() -> permissions.saveAndFlush(
                        PermissionJpaEntity.bootstrapDashboardView(command.createdAt())));
        PermissionJpaEntity userRead = permissions.findByCode(PermissionJpaEntity.USER_READ)
                .orElseGet(() -> permissions.saveAndFlush(
                        PermissionJpaEntity.bootstrapUserRead(command.createdAt())));
        PermissionJpaEntity userManage = permissions.findByCode(PermissionJpaEntity.USER_MANAGE)
                .orElseGet(() -> permissions.saveAndFlush(
                        PermissionJpaEntity.bootstrapUserManage(command.createdAt())));
        RoleJpaEntity role = roles.findByTenantIdAndNameIgnoreCase(command.tenantId(), ADMINISTRATOR_ROLE)
                .orElseGet(() -> roles.saveAndFlush(
                        RoleJpaEntity.bootstrapAdministrator(command.tenantId(), command.createdAt())));

        Optional<UserJpaEntity> existing = users.findByTenantIdAndEmail(command.tenantId(), command.email().value());
        boolean created = existing.isEmpty();
        UserJpaEntity user = existing.orElseGet(() -> users.saveAndFlush(UserJpaEntity.bootstrap(command)));

        insertAssociation("""
                INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at)
                VALUES (:tenantId, :userId, :roleId, :assignedAt)
                ON CONFLICT DO NOTHING
                """, command.tenantId(), user.id(), role.id(), command.createdAt());
        insertAssociation("""
                INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
                VALUES (:tenantId, :userId, :roleId, :assignedAt)
                ON CONFLICT DO NOTHING
                """, command.tenantId(), role.id(), dashboard.id(), command.createdAt());
        insertAssociation("""
                INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
                VALUES (:tenantId, :userId, :roleId, :assignedAt)
                ON CONFLICT DO NOTHING
                """, command.tenantId(), role.id(), userRead.id(), command.createdAt());
        insertAssociation("""
                INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
                VALUES (:tenantId, :userId, :roleId, :assignedAt)
                ON CONFLICT DO NOTHING
                """, command.tenantId(), role.id(), userManage.id(), command.createdAt());
        entityManager.createNativeQuery("""
                        INSERT INTO user_branches (
                            tenant_id, user_id, branch_id, primary_branch, assigned_at
                        ) VALUES (:tenantId, :userId, :branchId, true, :assignedAt)
                        ON CONFLICT DO NOTHING
                        """)
                .setParameter("tenantId", command.tenantId())
                .setParameter("userId", user.id())
                .setParameter("branchId", command.branchId())
                .setParameter("assignedAt", command.createdAt())
                .executeUpdate();
        entityManager.flush();
        return new BootstrapIdentityResult(user.id(), created);
    }

    private void insertAssociation(
            String sql,
            UUID tenantId,
            UUID userId,
            UUID roleId,
            Instant assignedAt) {
        entityManager.createNativeQuery(sql)
                .setParameter("tenantId", tenantId)
                .setParameter("userId", userId)
                .setParameter("roleId", roleId)
                .setParameter("assignedAt", assignedAt)
                .executeUpdate();
    }
}
