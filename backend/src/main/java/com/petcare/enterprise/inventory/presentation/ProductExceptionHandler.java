package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.ProductNotFoundException;
import com.petcare.enterprise.inventory.application.ProductSkuAlreadyExistsException;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorCode;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponse;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ProductExceptionHandler {

    private final ApiErrorResponseFactory errors;

    public ProductExceptionHandler(ApiErrorResponseFactory errors) {
        this.errors = errors;
    }

    @ExceptionHandler(ProductSkuAlreadyExistsException.class)
    public ResponseEntity<ApiErrorResponse> handleSkuConflict(ProductSkuAlreadyExistsException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage() != null ? exception.getMessage() : "Ya existe un producto con ese SKU en la clínica.");
    }

    @ExceptionHandler(ProductNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleNotFound(ProductNotFoundException exception) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                exception.getMessage() != null ? exception.getMessage() : "No se encontró el producto solicitado.");
    }
}
