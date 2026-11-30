package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.net.URI;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/patients/{patientId}/vaccinations")
class PatientVaccinationController {

    private final PatientVaccinationUseCase vaccinations;

    PatientVaccinationController(PatientVaccinationUseCase vaccinations) {
        this.vaccinations = Objects.requireNonNull(vaccinations, "vaccinations is required");
    }

    @GetMapping
    ResponseEntity<PatientVaccinationResponse.PageResponse> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "originType", required = false) String originType,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientVaccinationResponse.PageResponse.from(
                vaccinations.listByPatient(patientId, status, originType, page, size)));
    }

    @GetMapping("/card")
    ResponseEntity<PatientVaccinationResponse.CardResponse> card(@PathVariable("patientId") UUID patientId) {
        return ResponseEntity.ok(PatientVaccinationResponse.CardResponse.from(vaccinations.getCard(patientId)));
    }

    @GetMapping("/{vaccinationId}")
    ResponseEntity<PatientVaccinationResponse> getById(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("vaccinationId") UUID vaccinationId) {
        return ResponseEntity.ok(PatientVaccinationResponse.from(vaccinations.getById(patientId, vaccinationId)));
    }

    @PostMapping
    ResponseEntity<PatientVaccinationResponse> register(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody RegisterPatientVaccinationRequest request) {
        var created = vaccinations.register(patientId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/vaccinations/" + created.id());
        return ResponseEntity.created(location).body(PatientVaccinationResponse.from(created));
    }

    @PostMapping("/{vaccinationId}/corrections")
    ResponseEntity<PatientVaccinationResponse> correct(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("vaccinationId") UUID vaccinationId,
            @Valid @RequestBody CorrectPatientVaccinationRequest request) {
        var corrected = vaccinations.correct(patientId, vaccinationId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/vaccinations/" + corrected.id());
        return ResponseEntity.created(location).body(PatientVaccinationResponse.from(corrected));
    }
}
