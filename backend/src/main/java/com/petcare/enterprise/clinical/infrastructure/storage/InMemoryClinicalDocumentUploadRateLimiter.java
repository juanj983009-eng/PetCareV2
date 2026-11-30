package com.petcare.enterprise.clinical.infrastructure.storage;

import com.petcare.enterprise.clinical.application.ClinicalDocumentUploadRateLimiter;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
class InMemoryClinicalDocumentUploadRateLimiter implements ClinicalDocumentUploadRateLimiter {

    private final Map<String, Deque<Instant>> windows = new ConcurrentHashMap<>();

    @Override
    public boolean tryAcquire(UUID tenantId, UUID actorUserId, int maxRequestsPerMinute) {
        if (maxRequestsPerMinute <= 0) {
            return false;
        }
        String key = tenantId + ":" + actorUserId;
        Instant now = Instant.now();
        Instant cutoff = now.minusSeconds(60);
        Deque<Instant> timestamps = windows.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(cutoff)) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequestsPerMinute) {
                return false;
            }
            timestamps.addLast(now);
            return true;
        }
    }
}
