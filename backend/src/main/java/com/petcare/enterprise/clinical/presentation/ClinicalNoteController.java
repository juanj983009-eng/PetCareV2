package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.ClinicalNoteResult;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.CreateNoteCommand;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.NotePageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.time.Instant;
import java.util.List;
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
@RequestMapping("/api/v1/patients/{patientId}/notes")
class ClinicalNoteController {

    private final ClinicalNoteUseCase notes;

    ClinicalNoteController(ClinicalNoteUseCase notes) {
        this.notes = Objects.requireNonNull(notes, "notes is required");
    }

    @GetMapping
    ResponseEntity<NotePageResponse> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "noteType", required = false) String noteType,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(NotePageResponse.from(notes.listByPatient(patientId, noteType, page, size)));
    }

    @PostMapping
    ResponseEntity<ClinicalNoteResponse> create(
            @PathVariable("patientId") UUID patientId,
            @Valid @RequestBody CreateClinicalNoteRequest request) {
        ClinicalNoteResult created = notes.create(patientId, new CreateNoteCommand(
                request.branchId(), request.noteType(), request.content()));
        URI location = URI.create("/api/v1/patients/" + patientId + "/notes/" + created.id());
        return ResponseEntity.created(location).body(ClinicalNoteResponse.from(created));
    }

    record CreateClinicalNoteRequest(
            UUID branchId,
            @NotBlank(message = "El tipo de nota es obligatorio.")
            String noteType,
            @NotBlank(message = "El contenido de la nota es obligatorio.")
            @Size(max = 4000, message = "La nota clínica no debe superar 4000 caracteres.")
            String content) {
    }

    record ClinicalNoteResponse(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID authorUserId,
            String authorName,
            String noteType,
            String content,
            Instant createdAt) {

        static ClinicalNoteResponse from(ClinicalNoteResult r) {
            return new ClinicalNoteResponse(
                    r.id(), r.patientId(), r.branchId(), r.branchName(),
                    r.authorUserId(), r.authorName(), r.noteType(), r.content(), r.createdAt());
        }
    }

    record NotePageResponse(
            List<ClinicalNoteResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {

        static NotePageResponse from(NotePageResult p) {
            return new NotePageResponse(
                    p.content().stream().map(ClinicalNoteResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages());
        }
    }
}
