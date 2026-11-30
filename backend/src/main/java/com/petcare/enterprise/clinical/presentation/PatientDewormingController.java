package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientDewormingUseCase;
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
@RequestMapping("/api/v1/patients/{patientId}/dewormings")
class PatientDewormingController {

    private final PatientDewormingUseCase dewormings;

    PatientDewormingController(PatientDewormingUseCase dewormings) {
        this.dewormings = Objects.requireNonNull(dewormings, "dewormings is required");
    }

    @GetMapping
    ResponseEntity<PatientDewormingResponse.PageResponse> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "dewormingType", required = false) String dewormingType,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(PatientDewormingResponse.PageResponse.from(
                dewormings.listByPatient(patientId, dewormingType, status, page, size)));
    }

    @GetMapping("/{dewormingId}")
    ResponseEntity<PatientDewormingResponse> getById(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("dewormingId") UUID dewormingId) {
        return ResponseEntity.ok(PatientDewormingResponse.from(dewormings.getById(patientId, dewormingId)));
    }

    @PostMapping
    ResponseEntity<PatientDewormingResponse> register(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody RegisterPatientDewormingRequest request) {
        var created = dewormings.register(patientId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/dewormings/" + created.id());
        return ResponseEntity.created(location).body(PatientDewormingResponse.from(created));
    }

    @PostMapping("/{dewormingId}/corrections")
    ResponseEntity<PatientDewormingResponse> correct(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("dewormingId") UUID dewormingId,
            @Valid @RequestBody CorrectPatientDewormingRequest request) {
        var corrected = dewormings.correct(patientId, dewormingId, request.toCommand());
        URI location = URI.create("/api/v1/patients/" + patientId + "/dewormings/" + corrected.id());
        return ResponseEntity.created(location).body(PatientDewormingResponse.from(corrected));
    }
}
