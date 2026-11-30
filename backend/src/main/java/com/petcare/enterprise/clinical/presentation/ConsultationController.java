package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase;
import com.petcare.enterprise.clinical.application.ConsultationUseCase.StartConsultationResult;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
class ConsultationController {

    private final ConsultationUseCase consultations;

    ConsultationController(ConsultationUseCase consultations) {
        this.consultations = Objects.requireNonNull(consultations, "consultations is required");
    }

    @PostMapping("/api/v1/appointments/{appointmentId}/consultation")
    ResponseEntity<ConsultationResponse> startFromAppointment(
            @PathVariable("appointmentId") UUID appointmentId) {
        return toResponse(consultations.startFromAppointment(appointmentId));
    }

    @GetMapping("/api/v1/appointments/{appointmentId}/consultation")
    ResponseEntity<ConsultationResponse> getByAppointmentId(
            @PathVariable("appointmentId") UUID appointmentId) {
        var summary = consultations.getByAppointmentId(appointmentId);
        return ResponseEntity.ok(buildDetailedResponse(summary));
    }

    @PostMapping("/api/v1/consultations/{consultationId}/finalize")
    ResponseEntity<ConsultationResponse> finalizeConsultation(
            @PathVariable("consultationId") UUID consultationId) {
        var finalized = consultations.finalizeConsultation(consultationId);
        return ResponseEntity.ok(buildDetailedResponse(finalized));
    }

    @GetMapping("/api/v1/consultations/{consultationId}")
    ResponseEntity<ConsultationResponse> getById(
            @PathVariable("consultationId") UUID consultationId) {
        var summary = consultations.getById(consultationId);
        return ResponseEntity.ok(buildDetailedResponse(summary));
    }

    private ConsultationResponse buildDetailedResponse(ConsultationUseCase.ConsultationSummary summary) {
        var diagList = consultations.listDiagnoses(summary.id()).stream()
                .map(DiagnosisResponse::from)
                .toList();
        var prescList = consultations.listPrescriptions(summary.id()).stream()
                .map(PrescriptionResponse::from)
                .toList();
        var addendumList = consultations.listAddendums(summary.id()).stream()
                .map(ConsultationAddendumResponse::from)
                .toList();
        return ConsultationResponse.from(summary, diagList, prescList, addendumList);
    }

    @PutMapping("/api/v1/consultations/{consultationId}/evaluation")
    ResponseEntity<ConsultationResponse> saveEvaluation(
            @PathVariable("consultationId") UUID consultationId,
            @Valid @RequestBody SaveEvaluationRequest request) {
        return ResponseEntity.ok(ConsultationResponse.from(
                consultations.saveEvaluation(consultationId, request.toCommand())));
    }

    @GetMapping("/api/v1/consultations/{consultationId}/diagnoses")
    ResponseEntity<List<DiagnosisResponse>> listDiagnoses(
            @PathVariable("consultationId") UUID consultationId) {
        return ResponseEntity.ok(consultations.listDiagnoses(consultationId).stream()
                .map(DiagnosisResponse::from)
                .toList());
    }

    @PostMapping("/api/v1/consultations/{consultationId}/diagnoses")
    ResponseEntity<DiagnosisResponse> addDiagnosis(
            @PathVariable("consultationId") UUID consultationId,
            @Valid @RequestBody CreateDiagnosisRequest request) {
        var created = consultations.addDiagnosis(consultationId, request.toCommand());
        URI location = URI.create("/api/v1/consultations/" + consultationId + "/diagnoses/" + created.id());
        return ResponseEntity.created(location).body(DiagnosisResponse.from(created));
    }

    @PutMapping("/api/v1/consultations/{consultationId}/diagnoses/{diagnosisId}")
    ResponseEntity<DiagnosisResponse> updateDiagnosis(
            @PathVariable("consultationId") UUID consultationId,
            @PathVariable("diagnosisId") UUID diagnosisId,
            @Valid @RequestBody UpdateDiagnosisRequest request) {
        var updated = consultations.updateDiagnosis(consultationId, diagnosisId, request.toCommand());
        return ResponseEntity.ok(DiagnosisResponse.from(updated));
    }

    @GetMapping("/api/v1/patients/{patientId}/diagnoses")
    ResponseEntity<List<PatientDiagnosisResponse>> listPatientDiagnoses(
            @PathVariable("patientId") UUID patientId) {
        return ResponseEntity.ok(consultations.listPatientDiagnoses(patientId).stream()
                .map(PatientDiagnosisResponse::from)
                .toList());
    }

    @GetMapping("/api/v1/patients/{patientId}/consultations")
    ResponseEntity<PatientConsultationPageResponse> listPatientConsultations(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientConsultationPageResponse.from(
                consultations.listPatientConsultations(patientId, page, size)));
    }

    @GetMapping("/api/v1/consultations/{consultationId}/prescriptions")
    ResponseEntity<List<PrescriptionResponse>> listPrescriptions(
            @PathVariable("consultationId") UUID consultationId) {
        return ResponseEntity.ok(consultations.listPrescriptions(consultationId).stream()
                .map(PrescriptionResponse::from)
                .toList());
    }

    @PostMapping("/api/v1/consultations/{consultationId}/prescriptions")
    ResponseEntity<PrescriptionResponse> issuePrescription(
            @PathVariable("consultationId") UUID consultationId,
            @Valid @RequestBody IssuePrescriptionRequest request) {
        var created = consultations.issuePrescription(consultationId, request.toCommand());
        URI location = URI.create("/api/v1/consultations/" + consultationId + "/prescriptions/" + created.id());
        return ResponseEntity.created(location).body(PrescriptionResponse.from(created));
    }

    @GetMapping("/api/v1/consultations/{consultationId}/addendums")
    ResponseEntity<List<ConsultationAddendumResponse>> listAddendums(
            @PathVariable("consultationId") UUID consultationId) {
        return ResponseEntity.ok(consultations.listAddendums(consultationId).stream()
                .map(ConsultationAddendumResponse::from)
                .toList());
    }

    @GetMapping("/api/v1/consultations/{consultationId}/addendums/{addendumId}")
    ResponseEntity<ConsultationAddendumResponse> getAddendum(
            @PathVariable("consultationId") UUID consultationId,
            @PathVariable("addendumId") UUID addendumId) {
        return ResponseEntity.ok(ConsultationAddendumResponse.from(
                consultations.getAddendum(consultationId, addendumId)));
    }

    @PostMapping("/api/v1/consultations/{consultationId}/addendums")
    ResponseEntity<ConsultationAddendumResponse> addAddendum(
            @PathVariable("consultationId") UUID consultationId,
            @Valid @RequestBody CreateConsultationAddendumRequest request) {
        var created = consultations.addAddendum(consultationId, request.toCommand());
        URI location = URI.create("/api/v1/consultations/" + consultationId + "/addendums/" + created.id());
        return ResponseEntity.created(location).body(ConsultationAddendumResponse.from(created));
    }

    private static ResponseEntity<ConsultationResponse> toResponse(StartConsultationResult result) {
        URI location = URI.create("/api/v1/consultations/" + result.consultation().id());
        ConsultationResponse body = ConsultationResponse.from(result.consultation());
        if (result.created()) {
            return ResponseEntity.created(location).body(body);
        }
        return ResponseEntity.ok().location(location).body(body);
    }
}
