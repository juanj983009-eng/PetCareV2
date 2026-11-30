package com.petcare.enterprise.identity.application;

import com.petcare.enterprise.identity.domain.EmailAddress;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface IdentityRepository {

    Optional<LoginIdentity> findForLogin(UUID tenantId, EmailAddress email);

    Set<String> findEffectiveAuthorities(UUID tenantId, UUID userId);

    void updateLastAccess(UUID tenantId, UUID userId, Instant lastAccessAt);

    BootstrapIdentityResult ensureBootstrapIdentity(BootstrapIdentity command);

    default Optional<UserProfileData> findUserProfile(UUID tenantId, UUID userId) {
        return Optional.empty();
    }

    default Optional<SelfUserCredentials> findSelfCredentials(UUID tenantId, UUID userId) {
        return Optional.empty();
    }

    default int updateOwnProfile(UUID tenantId, UUID userId, String firstName, String lastName, Instant updatedAt) {
        return 0;
    }

    default int updateOwnCoverPreset(UUID tenantId, UUID userId, String coverPreset) {
        return 0;
    }

    default Optional<StoredAccountMedia> findOwnMedia(UUID tenantId, UUID userId, AccountMediaKind kind) {
        return Optional.empty();
    }

    default int updateOwnAvatar(UUID tenantId, UUID userId, String storageKey, String contentType) {
        return 0;
    }

    default int clearOwnAvatar(UUID tenantId, UUID userId) {
        return 0;
    }

    default int updateOwnCustomCover(UUID tenantId, UUID userId, String storageKey, String contentType) {
        return 0;
    }

    default int clearOwnCover(UUID tenantId, UUID userId) {
        return 0;
    }

    default int updateOwnPasswordHash(UUID tenantId, UUID userId, String passwordHash, Instant updatedAt) {
        return 0;
    }

    default List<SecurityActivityEvent> findRecentSecurityActivity(UUID tenantId, UUID userId, int limit) {
        return List.of();
    }

    record UserProfileData(
            String firstName,
            String lastName,
            String email,
            List<String> roles,
            String coverPreset,
            boolean hasAvatar,
            boolean hasCustomCover) {

        public UserProfileData(String firstName, String lastName, String email, List<String> roles, String coverPreset) {
            this(firstName, lastName, email, roles, coverPreset, false, false);
        }

        public UserProfileData(String firstName, String lastName, String email, List<String> roles) {
            this(firstName, lastName, email, roles, "azul-petcare", false, false);
        }
    }

    enum AccountMediaKind {
        AVATAR,
        COVER
    }

    record StoredAccountMedia(String storageKey, String contentType) {
    }

    record SelfUserCredentials(
            UUID id,
            UUID tenantId,
            String firstName,
            String lastName,
            String email,
            String passwordHash) {
    }

    record SecurityActivityEvent(
            String eventType,
            Instant occurredAt) {
    }
}
