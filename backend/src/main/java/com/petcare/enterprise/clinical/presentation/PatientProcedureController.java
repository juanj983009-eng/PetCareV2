package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientProcedureUseCase;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.net.URI;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/patients/{patientId}/procedures")
class PatientProcedureController {

    private final PatientProcedureUseCase procedures;

    PatientProcedureController(PatientProcedureUseCase procedures) {
        this.procedures = Objects.requireNonNull(procedures, "procedures is required");
    }

    @GetMapping
    ResponseEntity<PatientProcedureResponse.PageResponse> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "procedureType", required = false) String procedureType,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "followUpStatus", required = false) String followUpStatus,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientProcedureResponse.PageResponse.from(
                procedures.listByPatient(patientId, procedureType, status, followUpStatus, page, size)));
    }

    @GetMapping("/{procedureId}")
    ResponseEntity<PatientProcedureResponse> getById(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId) {
        return ResponseEntity.ok(PatientProcedureResponse.from(procedures.getById(patientId, procedureId)));
    }

    @GetMapping("/{procedureId}/materials")
    ResponseEntity<List<PatientProcedureResponse.MaterialResponse>> listMaterials(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId) {
        return ResponseEntity.ok(procedures.listMaterials(patientId, procedureId).stream()
                .map(PatientProcedureResponse.MaterialResponse::from)
                .toList());
    }

    @PostMapping
    ResponseEntity<PatientProcedureResponse> register(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody PatientProcedureRequests.RegisterRequest request) {
        var created = procedures.register(patientId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/procedures/" + created.id());
        return ResponseEntity.created(location).body(PatientProcedureResponse.from(created));
    }

    @PutMapping("/{procedureId}")
    ResponseEntity<PatientProcedureResponse> updateScheduled(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody PatientProcedureRequests.UpdateScheduledRequest request) {
        return ResponseEntity.ok(PatientProcedureResponse.from(
                procedures.updateScheduled(patientId, procedureId, request.toCommand())));
    }

    @PostMapping("/{procedureId}/start")
    ResponseEntity<PatientProcedureResponse> startExecution(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody(required = false) PatientProcedureRequests.StartRequest request) {
        var effective = request != null ? request : new PatientProcedureRequests.StartRequest(null, null, null, null, null);
        return ResponseEntity.ok(PatientProcedureResponse.from(
                procedures.startExecution(patientId, procedureId, effective.toCommand())));
    }

    @PostMapping("/{procedureId}/complete")
    ResponseEntity<PatientProcedureResponse> complete(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody PatientProcedureRequests.CompleteRequest request) {
        return ResponseEntity.ok(PatientProcedureResponse.from(
                procedures.complete(patientId, procedureId, request.toCommand())));
    }

    @PostMapping("/{procedureId}/cancel")
    ResponseEntity<PatientProcedureResponse> cancel(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody PatientProcedureRequests.CancelRequest request) {
        return ResponseEntity.ok(PatientProcedureResponse.from(
                procedures.cancel(patientId, procedureId, request.toCommand())));
    }

    @PostMapping("/{procedureId}/follow-ups")
    ResponseEntity<PatientProcedureResponse> addFollowUp(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody PatientProcedureRequests.FollowUpRequest request) {
        var updated = procedures.addFollowUp(patientId, procedureId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/procedures/" + procedureId);
        return ResponseEntity.created(location).body(PatientProcedureResponse.from(updated));
    }

    @PostMapping("/{procedureId}/corrections")
    ResponseEntity<PatientProcedureResponse> correct(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("procedureId") UUID procedureId,
            @Valid @RequestBody PatientProcedureRequests.CorrectRequest request) {
        var updated = procedures.correct(patientId, procedureId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/procedures/" + procedureId);
        return ResponseEntity.created(location).body(PatientProcedureResponse.from(updated));
    }
}
