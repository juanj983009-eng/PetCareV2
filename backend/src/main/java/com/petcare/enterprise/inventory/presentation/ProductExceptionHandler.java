package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.BranchAccessDeniedException;
import com.petcare.enterprise.inventory.application.BranchNotFoundException;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountNotFoundException;
import com.petcare.enterprise.inventory.application.ProductNotFoundException;
import com.petcare.enterprise.inventory.application.ProductSkuAlreadyExistsException;
import com.petcare.enterprise.inventory.application.StalePhysicalCountException;
import com.petcare.enterprise.inventory.domain.BatchExpiredException;
import com.petcare.enterprise.inventory.domain.BatchNotFoundException;
import com.petcare.enterprise.inventory.domain.BatchRequiredException;
import com.petcare.enterprise.inventory.domain.IncompatibleBatchException;
import com.petcare.enterprise.inventory.domain.InsufficientStockException;
import com.petcare.enterprise.inventory.domain.InvalidBatchStateException;
import com.petcare.enterprise.inventory.domain.InvalidInventoryQuantityException;
import com.petcare.enterprise.inventory.domain.ProductInactiveException;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorCode;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponse;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiFieldError;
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

    @ExceptionHandler(BranchNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleBranchNotFound(BranchNotFoundException exception) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                exception.getMessage() != null ? exception.getMessage() : "La sucursal solicitada no existe o no pertenece a la clínica.");
    }

    @ExceptionHandler(BranchAccessDeniedException.class)
    public ResponseEntity<ApiErrorResponse> handleBranchAccessDenied(BranchAccessDeniedException exception) {
        return errors.response(
                HttpStatus.FORBIDDEN,
                ApiErrorCode.ACCESS_DENIED,
                exception.getMessage() != null ? exception.getMessage() : "No cuenta con acceso a la sucursal indicada.");
    }

    @ExceptionHandler(IncompatibleBatchException.class)
    public ResponseEntity<ApiErrorResponse> handleIncompatibleBatch(IncompatibleBatchException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage() != null ? exception.getMessage() : "Los datos del lote no son compatibles con el lote existente.");
    }

    @ExceptionHandler(InvalidInventoryQuantityException.class)
    public ResponseEntity<ApiErrorResponse> handleInvalidQuantity(InvalidInventoryQuantityException exception) {
        return errors.response(
                HttpStatus.BAD_REQUEST,
                ApiErrorCode.VALIDATION_FAILED,
                exception.getMessage() != null ? exception.getMessage() : "La cantidad ingresada no es válida.");
    }

    @ExceptionHandler(BatchRequiredException.class)
    public ResponseEntity<ApiErrorResponse> handleBatchRequired(BatchRequiredException exception) {
        return errors.response(
                HttpStatus.BAD_REQUEST,
                ApiErrorCode.VALIDATION_FAILED,
                exception.getMessage() != null ? exception.getMessage() : "El producto requiere lote y fecha de vencimiento.");
    }

    @ExceptionHandler(ProductInactiveException.class)
    public ResponseEntity<ApiErrorResponse> handleProductInactive(ProductInactiveException exception) {
        return errors.response(
                HttpStatus.BAD_REQUEST,
                ApiErrorCode.VALIDATION_FAILED,
                exception.getMessage() != null ? exception.getMessage() : "El producto se encuentra inactivo.");
    }

    @ExceptionHandler(InsufficientStockException.class)
    public ResponseEntity<ApiErrorResponse> handleInsufficientStock(InsufficientStockException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage() != null ? exception.getMessage() : "Stock insuficiente para realizar la operación.");
    }

    @ExceptionHandler(BatchExpiredException.class)
    public ResponseEntity<ApiErrorResponse> handleBatchExpired(BatchExpiredException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage() != null ? exception.getMessage() : "El lote se encuentra vencido.");
    }

    @ExceptionHandler(InvalidBatchStateException.class)
    public ResponseEntity<ApiErrorResponse> handleInvalidBatchState(InvalidBatchStateException exception) {
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage() != null ? exception.getMessage() : "El lote no se encuentra disponible.");
    }

    @ExceptionHandler(BatchNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleBatchNotFound(BatchNotFoundException exception) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                exception.getMessage() != null ? exception.getMessage() : "El lote no fue encontrado.");
    }

    @ExceptionHandler(PhysicalInventoryCountNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handlePhysicalCountNotFound(PhysicalInventoryCountNotFoundException exception) {
        return errors.response(
                HttpStatus.NOT_FOUND,
                ApiErrorCode.RESOURCE_NOT_FOUND,
                exception.getMessage() != null ? exception.getMessage() : "No se encontró el conteo físico solicitado.");
    }

    @ExceptionHandler(StalePhysicalCountException.class)
    public ResponseEntity<ApiErrorResponse> handleStalePhysicalCount(StalePhysicalCountException exception) {
        var fieldErrors = exception.getChangedItems().stream()
                .map(item -> {
                    String key = item.batchId() != null
                            ? item.productId() + ":" + item.batchId()
                            : item.productId().toString();
                    String target = item.batchNumber() != null
                            ? item.productName() + " (Lote " + item.batchNumber() + ")"
                            : item.productName();
                    return new ApiFieldError(
                            key,
                            target + ": saldo esperado " + item.expectedSystemQuantity()
                                    + ", saldo actual " + item.actualSystemQuantity() + ".",
                            "STALE_BALANCE");
                })
                .toList();
        return errors.response(
                HttpStatus.CONFLICT,
                ApiErrorCode.CONFLICT,
                exception.getMessage(),
                fieldErrors);
    }
}
