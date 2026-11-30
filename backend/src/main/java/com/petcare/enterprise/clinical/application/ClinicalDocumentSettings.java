package com.petcare.enterprise.clinical.application;

public record ClinicalDocumentSettings(
        boolean uploadEnabled,
        long maxSizeBytes,
        int uploadRateLimitPerMinute) {
}
