package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.net.URI;
import java.time.LocalDate;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
class PatientTreatmentController {

    private final PatientTreatmentUseCase treatments;

    PatientTreatmentController(PatientTreatmentUseCase treatments) {
        this.treatments = Objects.requireNonNull(treatments, "treatments is required");
    }

    @GetMapping("/api/v1/patients/{patientId}/treatments")
    ResponseEntity<PatientTreatmentResponse.PageResponse> listByPatient(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "originType", required = false) String originType,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientTreatmentResponse.PageResponse.from(
                treatments.listByPatient(patientId, status, originType, page, size)));
    }

    @GetMapping("/api/v1/patients/{patientId}/treatments/upcoming-controls")
    ResponseEntity<List<PatientTreatmentResponse.UpcomingControlResponse>> listUpcomingControlsByPatient(
            @PathVariable("patientId") UUID patientId) {
        return ResponseEntity.ok(treatments.listUpcomingControlsByPatient(patientId).stream()
                .map(PatientTreatmentResponse.UpcomingControlResponse::from)
                .toList());
    }

    @GetMapping("/api/v1/treatments/upcoming-controls")
    ResponseEntity<PatientTreatmentResponse.UpcomingControlPageResponse> listUpcomingControls(
            @RequestParam(name = "branchId", required = false) UUID branchId,
            @RequestParam(name = "from", required = false) LocalDate from,
            @RequestParam(name = "to", required = false) LocalDate to,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientTreatmentResponse.UpcomingControlPageResponse.from(
                treatments.listUpcomingControls(branchId, from, to, page, size)));
    }

    @GetMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}")
    ResponseEntity<PatientTreatmentResponse> getById(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId) {
        return ResponseEntity.ok(PatientTreatmentResponse.from(treatments.getById(patientId, treatmentId)));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments")
    ResponseEntity<PatientTreatmentResponse> register(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody PatientTreatmentRequests.RegisterRequest request) {
        var created = treatments.register(patientId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/treatments/" + created.id());
        return ResponseEntity.created(location).body(PatientTreatmentResponse.from(created));
    }

    @PutMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}")
    ResponseEntity<PatientTreatmentResponse> update(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.UpdateRequest request) {
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.update(patientId, treatmentId, request.toCommand())));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/prescriptions")
    ResponseEntity<PatientTreatmentResponse> linkPrescriptions(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.LinkPrescriptionsRequest request) {
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.linkPrescriptions(patientId, treatmentId, request.toCommand())));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/start")
    ResponseEntity<PatientTreatmentResponse> start(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody(required = false) PatientTreatmentRequests.TransitionRequest request) {
        var effective = request != null ? request.toCommand() : new PatientTreatmentRequests.TransitionRequest(null, null, null).toCommand();
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.start(patientId, treatmentId, effective)));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/suspend")
    ResponseEntity<PatientTreatmentResponse> suspend(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.TransitionRequest request) {
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.suspend(patientId, treatmentId, request.toCommand())));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/complete")
    ResponseEntity<PatientTreatmentResponse> complete(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody(required = false) PatientTreatmentRequests.CompleteRequest request) {
        var effective = request != null ? request.toCommand() : new PatientTreatmentRequests.CompleteRequest(null, null, null).toCommand();
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.complete(patientId, treatmentId, effective)));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/cancel")
    ResponseEntity<PatientTreatmentResponse> cancel(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.TransitionRequest request) {
        return ResponseEntity.ok(PatientTreatmentResponse.from(
                treatments.cancel(patientId, treatmentId, request.toCommand())));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/follow-ups")
    ResponseEntity<PatientTreatmentResponse> addFollowUp(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.FollowUpRequest request) {
        var updated = treatments.addFollowUp(patientId, treatmentId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/treatments/" + treatmentId);
        return ResponseEntity.created(location).body(PatientTreatmentResponse.from(updated));
    }

    @PostMapping("/api/v1/patients/{patientId}/treatments/{treatmentId}/corrections")
    ResponseEntity<PatientTreatmentResponse> correct(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("treatmentId") UUID treatmentId,
            @Valid @RequestBody PatientTreatmentRequests.CorrectionRequest request) {
        var updated = treatments.correct(patientId, treatmentId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/treatments/" + treatmentId);
        return ResponseEntity.created(location).body(PatientTreatmentResponse.from(updated));
    }
}
