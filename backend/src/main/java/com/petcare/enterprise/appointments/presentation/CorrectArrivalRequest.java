package com.petcare.enterprise.appointments.presentation;

import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.CorrectArrivalCommand;
import jakarta.validation.constraints.NotBlank;
import java.util.UUID;

record CorrectArrivalRequest(
        @NotBlank(message = "El motivo de corrección es obligatorio.") String reason) {

    CorrectArrivalCommand toCommand(UUID appointmentId) {
        return new CorrectArrivalCommand(appointmentId, reason);
    }
}
