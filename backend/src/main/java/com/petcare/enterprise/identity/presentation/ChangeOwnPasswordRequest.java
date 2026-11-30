package com.petcare.enterprise.identity.presentation;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record ChangeOwnPasswordRequest(
        @NotBlank(message = "Ingresa tu contraseña actual.")
        String currentPassword,
        @NotBlank(message = "Ingresa una nueva contraseña.")
        @Size(min = 12, max = 200, message = "La nueva contraseña debe tener entre 12 y 200 caracteres.")
        String newPassword,
        @NotBlank(message = "Confirma la nueva contraseña.")
        String confirmPassword) {
}
