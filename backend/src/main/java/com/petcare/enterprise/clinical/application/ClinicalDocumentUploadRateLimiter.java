package com.petcare.enterprise.clinical.application;

import java.util.UUID;

public interface ClinicalDocumentUploadRateLimiter {

    boolean tryAcquire(UUID tenantId, UUID actorUserId, int maxRequestsPerMinute);
}
