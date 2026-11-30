package com.petcare.enterprise.notifications.presentation;

import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.InvalidNotificationQueryException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.NotificationBranchForbiddenException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.NotificationNotFoundException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.OwnerNotificationsNotAcceptedException;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorCode;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponse;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import java.util.Objects;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = PreventiveNotificationController.class)
class PreventiveNotificationExceptionHandler {

    private final ApiErrorResponseFactory errorFactory;

    PreventiveNotificationExceptionHandler(ApiErrorResponseFactory errorFactory) {
        this.errorFactory = Objects.requireNonNull(errorFactory, "errorFactory is required");
    }

    @ExceptionHandler(NotificationNotFoundException.class)
    ResponseEntity<ApiErrorResponse> handleNotFound(NotificationNotFoundException ex) {
        return errorFactory.response(HttpStatus.NOT_FOUND, ApiErrorCode.RESOURCE_NOT_FOUND, ex.getMessage());
    }

    @ExceptionHandler(NotificationBranchForbiddenException.class)
    ResponseEntity<ApiErrorResponse> handleForbidden(NotificationBranchForbiddenException ex) {
        return errorFactory.response(HttpStatus.FORBIDDEN, ApiErrorCode.ACCESS_DENIED, ex.getMessage());
    }

    @ExceptionHandler(OwnerNotificationsNotAcceptedException.class)
    ResponseEntity<ApiErrorResponse> handleConsentConflict(OwnerNotificationsNotAcceptedException ex) {
        return errorFactory.response(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, ex.getMessage());
    }

    @ExceptionHandler(InvalidNotificationQueryException.class)
    ResponseEntity<ApiErrorResponse> handleValidation(InvalidNotificationQueryException ex) {
        return errorFactory.response(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, ex.getMessage());
    }
}
