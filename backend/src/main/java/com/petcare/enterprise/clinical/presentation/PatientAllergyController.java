package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientAllergyUseCase;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/patients/{patientId}/allergies")
class PatientAllergyController {

    private final PatientAllergyUseCase allergies;

    PatientAllergyController(PatientAllergyUseCase allergies) {
        this.allergies = Objects.requireNonNull(allergies, "allergies is required");
    }

    @GetMapping
    ResponseEntity<List<PatientAllergyResponse>> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "status", required = false) String status) {
        return ResponseEntity.ok(allergies.listByPatient(patientId, status).stream()
                .map(PatientAllergyResponse::from)
                .toList());
    }

    @GetMapping("/{allergyId}")
    ResponseEntity<PatientAllergyResponse> getById(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("allergyId") UUID allergyId) {
        return ResponseEntity.ok(PatientAllergyResponse.from(allergies.getById(patientId, allergyId)));
    }

    @PostMapping
    ResponseEntity<PatientAllergyResponse> register(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody CreatePatientAllergyRequest request) {
        var created = allergies.register(patientId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/allergies/" + created.id());
        return ResponseEntity.created(location).body(PatientAllergyResponse.from(created));
    }

    @PutMapping("/{allergyId}")
    ResponseEntity<PatientAllergyResponse> update(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("allergyId") UUID allergyId,
            @Valid @RequestBody UpdatePatientAllergyRequest request) {
        var updated = allergies.update(patientId, allergyId, request.toCommand());
        return ResponseEntity.ok(PatientAllergyResponse.from(updated));
    }

    @PatchMapping("/{allergyId}/status")
    ResponseEntity<PatientAllergyResponse> changeStatus(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("allergyId") UUID allergyId,
            @Valid @RequestBody ChangePatientAllergyStatusRequest request) {
        var updated = allergies.changeStatus(patientId, allergyId, request.toCommand());
        return ResponseEntity.ok(PatientAllergyResponse.from(updated));
    }
}
