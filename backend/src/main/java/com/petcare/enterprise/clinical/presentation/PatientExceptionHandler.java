package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.RateLimitExceededException;
import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.UnsupportedMediaException;
import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.UploadDisabledException;
import com.petcare.enterprise.clinical.application.InvalidPatientAllergyDataException;
import com.petcare.enterprise.clinical.application.InvalidPreventiveCareDataException;
import com.petcare.enterprise.clinical.application.PatientAllergyNotFoundException;
import com.petcare.enterprise.clinical.application.PatientNotFoundException;
import com.petcare.enterprise.clinical.application.PatientRegistrationException;
import com.petcare.enterprise.clinical.application.PreventiveCareAccessDeniedException;
import com.petcare.enterprise.clinical.application.PreventiveCareConflictException;
import com.petcare.enterprise.clinical.application.PreventiveCareResourceNotFoundException;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorCode;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponse;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiFieldError;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class PatientExceptionHandler {
    private final ApiErrorResponseFactory errors;

    PatientExceptionHandler(ApiErrorResponseFactory errors) {
        this.errors = errors;
    }

    @ExceptionHandler(PatientRegistrationException.class)
    ResponseEntity<ApiErrorResponse> registration(PatientRegistrationException exception) {
        return switch (exception.kind()) {
            case OWNER_UNAVAILABLE -> errors.response(
                    HttpStatus.NOT_FOUND,
                    ApiErrorCode.RESOURCE_NOT_FOUND,
                    "No se encontró el propietario solicitado.");
            case MICROCHIP_CONFLICT -> errors.response(
                    HttpStatus.CONFLICT,
                    ApiErrorCode.CONFLICT,
                    "Ya existe un paciente con ese microchip en la clínica.");
        };
    }

    @ExceptionHandler(PatientNotFoundException.class)
    ResponseEntity<ApiErrorResponse> patientNotFound(PatientNotFoundException ignored) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                "No se encontró el paciente solicitado.");
    }

    @ExceptionHandler(PatientAllergyNotFoundException.class)
    ResponseEntity<ApiErrorResponse> allergyNotFound(PatientAllergyNotFoundException ignored) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                "No se encontró la alergia clínica solicitada.");
    }

    @ExceptionHandler(InvalidPatientAllergyDataException.class)
    ResponseEntity<ApiErrorResponse> invalidAllergyData(InvalidPatientAllergyDataException exception) {
        if (exception.field() != null && !exception.field().isBlank()) {
            return errors.response(
                    HttpStatus.BAD_REQUEST,
                    ApiErrorCode.VALIDATION_FAILED,
                    exception.getMessage(),
                    List.of(new ApiFieldError(
                            exception.field(),
                            "INVALID_VALUE",
                            exception.getMessage())));
        }
        return errors.response(
                HttpStatus.BAD_REQUEST,
                ApiErrorCode.VALIDATION_FAILED,
                exception.getMessage());
    }

    @ExceptionHandler(PreventiveCareResourceNotFoundException.class)
    ResponseEntity<ApiErrorResponse> preventiveNotFound(PreventiveCareResourceNotFoundException exception) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                exception.getMessage());
    }

    @ExceptionHandler(PreventiveCareConflictException.class)
    ResponseEntity<ApiErrorResponse> preventiveConflict(PreventiveCareConflictException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage());
    }

    @ExceptionHandler(PreventiveCareAccessDeniedException.class)
    ResponseEntity<ApiErrorResponse> preventiveAccessDenied(PreventiveCareAccessDeniedException exception) {
        return errors.response(
                HttpStatus.FORBIDDEN,
                ApiErrorCode.ACCESS_DENIED,
                exception.getMessage());
    }

    @ExceptionHandler(InvalidPreventiveCareDataException.class)
    ResponseEntity<ApiErrorResponse> invalidPreventiveData(InvalidPreventiveCareDataException exception) {
        if (exception.field() != null && !exception.field().isBlank()) {
            return errors.response(
                    HttpStatus.BAD_REQUEST,
                    ApiErrorCode.VALIDATION_FAILED,
                    exception.getMessage(),
                    List.of(new ApiFieldError(
                            exception.field(),
                            "INVALID_VALUE",
                            exception.getMessage())));
        }
        return errors.response(
                HttpStatus.BAD_REQUEST,
                ApiErrorCode.VALIDATION_FAILED,
                exception.getMessage());
    }

    @ExceptionHandler(UnsupportedMediaException.class)
    ResponseEntity<ApiErrorResponse> unsupportedDocumentMedia(UnsupportedMediaException exception) {
        return errors.response(
                HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                ApiErrorCode.UNSUPPORTED_MEDIA_TYPE,
                exception.getMessage());
    }

    @ExceptionHandler(RateLimitExceededException.class)
    ResponseEntity<ApiErrorResponse> documentRateLimited(RateLimitExceededException exception) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header("Retry-After", "60")
                .body(errors.response(
                        HttpStatus.TOO_MANY_REQUESTS,
                        ApiErrorCode.RATE_LIMIT_EXCEEDED,
                        exception.getMessage()).getBody());
    }

    @ExceptionHandler(UploadDisabledException.class)
    ResponseEntity<ApiErrorResponse> documentUploadDisabled(UploadDisabledException exception) {
        return errors.response(
                HttpStatus.SERVICE_UNAVAILABLE,
                ApiErrorCode.SERVICE_UNAVAILABLE,
                exception.getMessage());
    }
}
