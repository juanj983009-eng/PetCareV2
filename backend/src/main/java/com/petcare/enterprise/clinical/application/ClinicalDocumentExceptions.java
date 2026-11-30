package com.petcare.enterprise.clinical.application;

public final class ClinicalDocumentExceptions {

    private ClinicalDocumentExceptions() {
    }

    public static final class UploadDisabledException extends RuntimeException {
        public UploadDisabledException(String message) {
            super(message);
        }
    }

    public static final class RateLimitExceededException extends RuntimeException {
        public RateLimitExceededException(String message) {
            super(message);
        }
    }

    public static final class UnsupportedMediaException extends RuntimeException {
        public UnsupportedMediaException(String message) {
            super(message);
        }
    }
}
