package com.petcare.enterprise.appointments.application;

import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.AppointmentStatusHistoryRecord;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.NewAppointmentRecord;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.VeterinarianEligibility;
import com.petcare.enterprise.appointments.domain.AppointmentCreated;
import com.petcare.enterprise.appointments.domain.AppointmentStatus;
import com.petcare.enterprise.appointments.domain.AppointmentType;
import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AppointmentScheduleService implements AppointmentScheduleUseCase, AppointmentConsultationGateway {

    private static final int MAX_PAGE_SIZE = 50;
    private static final int MAX_REASON_LENGTH = 500;
    private static final int MAX_NOTES_LENGTH = 1000;

    /**
     * Zona horaria de referencia predeterminada para calcular el día calendario actual ("hoy")
     * cuando no se filtra por una sucursal específica. Coherente con la configuración clínica
     * y los horarios mostrados en la sede central de PetCare Enterprise (America/Lima).
     */
    private static final ZoneId DEFAULT_REFERENCE_ZONE = ZoneId.of("America/Lima");

    private final TenantContext tenantContext;
    private final AppointmentScheduleRepository repository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final AppointmentEventPublisher eventPublisher;
    private final Clock clock;

    public AppointmentScheduleService(
            TenantContext tenantContext,
            AppointmentScheduleRepository repository,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            AppointmentEventPublisher eventPublisher,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.audit = Objects.requireNonNull(audit, "audit is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
        this.eventPublisher = Objects.requireNonNull(eventPublisher, "eventPublisher is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public AppointmentPage listSchedule(AppointmentScheduleQuery query) {
        UUID tenantId = tenantContext.requireTenant().tenantId();
        NormalizedAppointmentQuery normalized = normalize(query);
        return repository.search(tenantId, normalized);
    }

    @Override
    @Transactional(readOnly = true)
    public AppointmentFilterOptions listOptions() {
        return listOptions(null);
    }

    @Override
    @Transactional(readOnly = true)
    public AppointmentFilterOptions listOptions(String branchId) {
        UUID tenantId = tenantContext.requireTenant().tenantId();
        UUID filterBranchId = parseOptionalUuid(
                branchId,
                "branchId",
                "El identificador de sucursal no es un UUID válido.");
        List<BranchOption> branches = repository.findActiveBranches(tenantId);
        List<VeterinarianOption> veterinarians = repository.findActiveVeterinarians(tenantId);
        if (filterBranchId != null) {
            veterinarians = veterinarians.stream()
                    .filter(vet -> vet.branchIds() != null && vet.branchIds().contains(filterBranchId))
                    .toList();
        }
        return new AppointmentFilterOptions(branches, veterinarians);
    }

    @Override
    @Transactional(readOnly = true)
    public AppointmentActivity getActivity(String branchId) {
        UUID tenantId = tenantContext.requireTenant().tenantId();
        UUID filterBranchId = parseOptionalUuid(
                branchId,
                "branchId",
                "El identificador de sucursal no es un UUID válido.");

        ZoneId effectiveZone = DEFAULT_REFERENCE_ZONE;
        if (filterBranchId != null) {
            BranchOption branch = repository.findActiveBranchById(tenantId, filterBranchId)
                    .orElseThrow(AppointmentResourceNotFoundException::new);
            try {
                effectiveZone = ZoneId.of(branch.timeZone());
            } catch (Exception exception) {
                throw new InvalidAppointmentScheduleQueryException(
                        "branchId",
                        "La zona horaria configurada en la sucursal no es válida.");
            }
        }

        LocalDate today = LocalDate.ofInstant(clock.instant(), effectiveZone);
        LocalDate startDate = today.minusDays(6);
        LocalDate endDate = today;

        List<AppointmentScheduleRepository.AppointmentActivityDayRecord> records =
                repository.findActivityByDateRange(tenantId, filterBranchId, startDate, endDate);

        Map<LocalDate, AppointmentScheduleRepository.AppointmentActivityDayRecord> recordMap =
                records.stream()
                        .collect(Collectors.toMap(
                                AppointmentScheduleRepository.AppointmentActivityDayRecord::date,
                                r -> r,
                                (existing, replacing) -> existing,
                                LinkedHashMap::new));

        List<AppointmentActivityDay> items = new ArrayList<>(7);
        for (int i = 6; i >= 0; i--) {
            LocalDate day = today.minusDays(i);
            AppointmentScheduleRepository.AppointmentActivityDayRecord rec = recordMap.get(day);
            long completed = rec != null ? rec.completedCount() : 0L;
            long other = rec != null ? rec.otherCount() : 0L;
            items.add(new AppointmentActivityDay(day, completed, other, completed + other));
        }

        return new AppointmentActivity(effectiveZone.getId(), startDate, endDate, items);
    }

    @Override
    @Transactional
    public AppointmentSummary createAppointment(CreateAppointmentCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointment",
                    "Los datos de la cita son obligatorios.");
        }
        if (command.patientId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "patientId",
                    "El paciente es obligatorio.");
        }
        if (command.branchId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La sucursal es obligatoria.");
        }
        if (command.veterinarianId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario es obligatorio.");
        }

        AppointmentType parsedType = AppointmentType.parse(command.appointmentType())
                .orElseThrow(() -> new InvalidAppointmentScheduleQueryException(
                        "appointmentType",
                        "El tipo de cita no pertenece al catálogo permitido."));

        LocalDateTime startsAtLocal = parseLocalDateTime(
                command.startsAtLocal(),
                "startsAtLocal",
                "La fecha y hora de inicio es obligatoria en formato ISO local (YYYY-MM-DDTHH:mm).");
        LocalDateTime endsAtLocal = parseLocalDateTime(
                command.endsAtLocal(),
                "endsAtLocal",
                "La fecha y hora de fin es obligatoria en formato ISO local (YYYY-MM-DDTHH:mm).");

        if (!endsAtLocal.isAfter(startsAtLocal)) {
            throw new InvalidAppointmentScheduleQueryException(
                    "endsAtLocal",
                    "La fecha y hora de fin debe ser posterior a la fecha y hora de inicio.");
        }

        String normalizedReason = normalizeOptionalText(
                command.reason(),
                MAX_REASON_LENGTH,
                "reason",
                "El motivo no puede superar los " + MAX_REASON_LENGTH + " caracteres.");
        String normalizedNotes = normalizeOptionalText(
                command.notes(),
                MAX_NOTES_LENGTH,
                "notes",
                "Las observaciones no pueden superar los " + MAX_NOTES_LENGTH + " caracteres.");

        BranchOption branch = repository.findActiveBranchById(tenantId, command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        ZoneId branchZone;
        try {
            branchZone = ZoneId.of(branch.timeZone());
        } catch (Exception exception) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La zona horaria configurada en la sucursal no es válida.");
        }

        Instant startsAt = resolveInstantInBranchZone(startsAtLocal, branchZone, "startsAtLocal");
        Instant endsAt = resolveInstantInBranchZone(endsAtLocal, branchZone, "endsAtLocal");

        if (!endsAt.isAfter(startsAt)) {
            throw new InvalidAppointmentScheduleQueryException(
                    "endsAtLocal",
                    "La fecha y hora de fin debe ser posterior a la fecha y hora de inicio.");
        }

        String patientName = repository.findActivePatientName(tenantId, command.patientId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        VeterinarianEligibility veterinarian = repository.findActiveUserEligibility(
                        tenantId,
                        command.veterinarianId(),
                        command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        if (!veterinarian.hasVeterinarianRole()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El usuario seleccionado no cuenta con el rol VETERINARIO activo en la clínica.");
        }
        if (!veterinarian.assignedToBranch()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario seleccionado no se encuentra asignado a la sucursal indicada.");
        }

        if (repository.hasOverlappingActiveAppointment(tenantId, command.veterinarianId(), startsAt, endsAt)) {
            throw new AppointmentTimeConflictException();
        }

        Instant now = clock.instant();
        UUID appointmentId = UUID.randomUUID();
        String status = AppointmentStatus.PROGRAMADA.name();

        AppointmentSummary created;
        try {
            created = repository.insertAppointment(new NewAppointmentRecord(
                    appointmentId,
                    tenantId,
                    branch.id(),
                    branch.name(),
                    command.patientId(),
                    patientName,
                    veterinarian.id(),
                    veterinarian.fullName(),
                    startsAt,
                    endsAt,
                    parsedType.name(),
                    status,
                    normalizedReason,
                    normalizedNotes,
                    metadata.actorUserId(),
                    now));
        } catch (DataIntegrityViolationException exception) {
            throw new AppointmentTimeConflictException();
        }

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                created.branchId(),
                "APPOINTMENT",
                created.id(),
                "APPOINTMENT_CREATED",
                now,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "appointmentId", created.id().toString(),
                        "branchId", created.branchId().toString(),
                        "patientId", created.patientId().toString(),
                        "veterinarianId", created.veterinarianId().toString(),
                        "createdBy", metadata.actorUserId().toString(),
                        "startsAt", created.startsAt().toString(),
                        "endsAt", created.endsAt().toString(),
                        "appointmentType", created.appointmentType(),
                        "status", created.status())));

        eventPublisher.publish(new AppointmentCreated(
                tenantId,
                created.id(),
                created.branchId(),
                created.patientId(),
                created.veterinarianId(),
                metadata.actorUserId(),
                created.startsAt(),
                created.endsAt(),
                created.appointmentType(),
                created.status(),
                metadata.correlationId()));

        return created;
    }

    @Override
    @Transactional
    public AppointmentSummary updateStatus(UpdateAppointmentStatusCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "status",
                    "Los datos del cambio de estado son obligatorios.");
        }
        if (command.appointmentId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointmentId",
                    "El identificador de la cita es obligatorio.");
        }
        if (command.status() == null || command.status().isBlank()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "status",
                    "El estado de destino es obligatorio.");
        }

        String normalizedTarget = command.status().trim().toUpperCase(Locale.ROOT);

        for (int attempt = 0; attempt < 3; attempt++) {
            AppointmentSummary current = repository.findById(tenantId, command.appointmentId())
                    .orElseThrow(AppointmentResourceNotFoundException::new);

            AppointmentStatus targetStatus = parseAllowedTargetStatus(current.status(), normalizedTarget);
            AppointmentStatus currentStatus = AppointmentStatus.valueOf(current.status());

            if (currentStatus == targetStatus) {
                return current;
            }

            Instant now = clock.instant();
            if (!isAllowedTransition(currentStatus, targetStatus)
                    || (targetStatus == AppointmentStatus.NO_ASISTIO && current.endsAt().isAfter(now))) {
                throw new InvalidAppointmentStatusTransitionException(currentStatus.name(), targetStatus.name());
            }
            if (targetStatus == AppointmentStatus.EN_ESPERA
                    && isAppointmentFromPastBranchDay(tenantId, current.branchId(), current.startsAt(), now)) {
                throw new InvalidAppointmentStatusTransitionException(
                        "No se puede registrar la llegada porque la fecha de la cita ya pasó según la zona horaria de la sede. Reprográmala para atender al paciente.");
            }

            boolean updated = repository.updateStatusConditionally(
                    tenantId,
                    command.appointmentId(),
                    currentStatus.name(),
                    targetStatus.name(),
                    now);

            if (updated) {
                AppointmentSummary updatedSummary = new AppointmentSummary(
                        current.id(),
                        current.startsAt(),
                        current.endsAt(),
                        current.appointmentType(),
                        targetStatus.name(),
                        current.patientId(),
                        current.patientName(),
                        current.branchId(),
                        current.branchName(),
                        current.veterinarianId(),
                        current.veterinarianFullName());

                repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                        UUID.randomUUID(),
                        tenantId,
                        updatedSummary.id(),
                        currentStatus.name(),
                        targetStatus.name(),
                        metadata.actorUserId(),
                        now,
                        metadata.correlationId()));

                auditWriter.append(new AuditRecord(
                        UUID.randomUUID(),
                        tenantId,
                        metadata.actorUserId(),
                        updatedSummary.branchId(),
                        "APPOINTMENT",
                        updatedSummary.id(),
                        "APPOINTMENT_STATUS_CHANGED",
                        now,
                        null,
                        metadata.correlationId(),
                        Map.of("status", currentStatus.name()),
                        Map.of(
                                "appointmentId", updatedSummary.id().toString(),
                                "branchId", updatedSummary.branchId().toString(),
                                "previousStatus", currentStatus.name(),
                                "newStatus", targetStatus.name())));

                return updatedSummary;
            }
        }

        throw new InvalidAppointmentStatusTransitionException();
    }

    @Override
    @Transactional
    public AppointmentSummary rescheduleAppointment(RescheduleAppointmentCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "startsAtLocal",
                    "Los datos para reprogramar la cita son obligatorios.");
        }
        if (command.appointmentId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointmentId",
                    "El identificador de la cita es obligatorio.");
        }
        if (command.branchId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La sucursal es obligatoria.");
        }
        if (command.veterinarianId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario es obligatorio.");
        }

        AppointmentSummary current = repository.findById(tenantId, command.appointmentId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        AppointmentStatus currentStatus = AppointmentStatus.valueOf(current.status());
        if (currentStatus == AppointmentStatus.EN_ESPERA) {
            throw new InvalidAppointmentStatusTransitionException(
                    "Esta cita tiene una llegada registrada. Si fue un error, corrige el registro de llegada antes de reprogramarla.");
        }
        if (currentStatus != AppointmentStatus.PROGRAMADA
                && currentStatus != AppointmentStatus.CONFIRMADA) {
            throw new InvalidAppointmentStatusTransitionException(
                    currentStatus.name(),
                    AppointmentStatus.PROGRAMADA.name());
        }

        BranchOption branch = repository.findActiveBranchById(tenantId, command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        VeterinarianEligibility veterinarian = repository
                .findActiveUserEligibility(tenantId, command.veterinarianId(), command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        if (!veterinarian.hasVeterinarianRole()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El usuario seleccionado no posee el rol VETERINARIO en el tenant.");
        }
        if (!veterinarian.assignedToBranch()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario seleccionado no tiene asignación explícita a la sucursal.");
        }

        ZoneId branchZone;
        try {
            branchZone = ZoneId.of(branch.timeZone());
        } catch (Exception exception) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La zona horaria configurada en la sucursal no es válida.");
        }
        LocalDateTime startLocal = parseLocalDateTime(
                command.startsAtLocal(),
                "startsAtLocal",
                "La fecha y hora de inicio deben usar el formato local YYYY-MM-DDTHH:mm.");
        LocalDateTime endLocal = parseLocalDateTime(
                command.endsAtLocal(),
                "endsAtLocal",
                "La fecha y hora de término deben usar el formato local YYYY-MM-DDTHH:mm.");

        Instant startsAt = resolveInstantInBranchZone(startLocal, branchZone, "startsAtLocal");
        Instant endsAt = resolveInstantInBranchZone(endLocal, branchZone, "endsAtLocal");

        if (!endsAt.isAfter(startsAt)) {
            throw new InvalidAppointmentScheduleQueryException(
                    "endsAtLocal",
                    "La fecha y hora de término deben ser posteriores a la de inicio.");
        }

        AppointmentStatus targetStatus = AppointmentStatus.PROGRAMADA;
        if (current.branchId().equals(branch.id())
                && current.veterinarianId().equals(veterinarian.id())
                && current.startsAt().equals(startsAt)
                && current.endsAt().equals(endsAt)
                && currentStatus == targetStatus) {
            return current;
        }

        if (repository.hasOverlappingActiveAppointmentExcluding(
                tenantId, veterinarian.id(), startsAt, endsAt, current.id())) {
            throw new AppointmentTimeConflictException();
        }

        Instant now = clock.instant();
        boolean updated;
        try {
            updated = repository.rescheduleConditionally(
                    new AppointmentScheduleRepository.RescheduleAppointmentMutation(
                            tenantId,
                            current.id(),
                            currentStatus.name(),
                            current.branchId(),
                            current.veterinarianId(),
                            current.startsAt(),
                            current.endsAt(),
                            branch.id(),
                            veterinarian.id(),
                            startsAt,
                            endsAt,
                            targetStatus.name(),
                            now));
        } catch (DataIntegrityViolationException exception) {
            throw new AppointmentTimeConflictException();
        }

        if (!updated) {
            AppointmentSummary latest = repository.findById(tenantId, command.appointmentId())
                    .orElseThrow(AppointmentResourceNotFoundException::new);
            if (latest.branchId().equals(branch.id())
                    && latest.veterinarianId().equals(veterinarian.id())
                    && latest.startsAt().equals(startsAt)
                    && latest.endsAt().equals(endsAt)
                    && targetStatus.name().equals(latest.status())) {
                return latest;
            }
            throw new AppointmentConcurrentModificationException();
        }

        AppointmentSummary updatedSummary = new AppointmentSummary(
                current.id(),
                startsAt,
                endsAt,
                current.appointmentType(),
                targetStatus.name(),
                current.patientId(),
                current.patientName(),
                branch.id(),
                branch.name(),
                veterinarian.id(),
                veterinarian.fullName());

        if (currentStatus == AppointmentStatus.CONFIRMADA) {
            repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                    UUID.randomUUID(),
                    tenantId,
                    updatedSummary.id(),
                    currentStatus.name(),
                    targetStatus.name(),
                    metadata.actorUserId(),
                    now,
                    metadata.correlationId()));
        }

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                branch.id(),
                "APPOINTMENT",
                updatedSummary.id(),
                "APPOINTMENT_RESCHEDULED",
                now,
                null,
                metadata.correlationId(),
                Map.of(
                        "branchId", current.branchId().toString(),
                        "veterinarianId", current.veterinarianId().toString(),
                        "startsAt", current.startsAt().toString(),
                        "endsAt", current.endsAt().toString(),
                        "status", currentStatus.name()),
                Map.of(
                        "appointmentId", updatedSummary.id().toString(),
                        "branchId", branch.id().toString(),
                        "veterinarianId", veterinarian.id().toString(),
                        "startsAt", startsAt.toString(),
                        "endsAt", endsAt.toString(),
                        "status", targetStatus.name())));

        eventPublisher.publish(new com.petcare.enterprise.appointments.domain.AppointmentRescheduled(
                tenantId,
                updatedSummary.id(),
                current.branchId(),
                branch.id(),
                current.veterinarianId(),
                veterinarian.id(),
                current.startsAt(),
                current.endsAt(),
                startsAt,
                endsAt,
                currentStatus.name(),
                targetStatus.name(),
                metadata.actorUserId(),
                metadata.correlationId()));

        return updatedSummary;
    }

    @Override
    @Transactional
    public AppointmentSummary rescheduleNoShow(RescheduleAppointmentCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointment",
                    "Los datos de la reprogramación son obligatorios.");
        }
        if (command.appointmentId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointmentId",
                    "El identificador de la cita original es obligatorio.");
        }
        if (command.branchId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La sucursal es obligatoria.");
        }
        if (command.veterinarianId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario es obligatorio.");
        }

        AppointmentSummary original = repository.findById(tenantId, command.appointmentId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        if (!AppointmentStatus.NO_ASISTIO.name().equals(original.status())) {
            throw new InvalidAppointmentStatusTransitionException(
                    "Solo se puede generar una nueva cita desde una cita en estado No asistió.");
        }

        BranchOption branch = repository.findActiveBranchById(tenantId, command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        VeterinarianEligibility veterinarian = repository
                .findActiveUserEligibility(tenantId, command.veterinarianId(), command.branchId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        if (!veterinarian.hasVeterinarianRole()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El usuario seleccionado no posee el rol VETERINARIO en el tenant.");
        }
        if (!veterinarian.assignedToBranch()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "veterinarianId",
                    "El veterinario seleccionado no tiene asignación explícita a la sucursal.");
        }

        ZoneId branchZone;
        try {
            branchZone = ZoneId.of(branch.timeZone());
        } catch (Exception exception) {
            throw new InvalidAppointmentScheduleQueryException(
                    "branchId",
                    "La zona horaria configurada en la sucursal no es válida.");
        }
        LocalDateTime startLocal = parseLocalDateTime(
                command.startsAtLocal(),
                "startsAtLocal",
                "La fecha y hora de inicio deben usar el formato local YYYY-MM-DDTHH:mm.");
        LocalDateTime endLocal = parseLocalDateTime(
                command.endsAtLocal(),
                "endsAtLocal",
                "La fecha y hora de término deben usar el formato local YYYY-MM-DDTHH:mm.");

        Instant startsAt = resolveInstantInBranchZone(startLocal, branchZone, "startsAtLocal");
        Instant endsAt = resolveInstantInBranchZone(endLocal, branchZone, "endsAtLocal");

        if (!endsAt.isAfter(startsAt)) {
            throw new InvalidAppointmentScheduleQueryException(
                    "endsAtLocal",
                    "La fecha y hora de término deben ser posteriores a la de inicio.");
        }

        if (repository.hasOverlappingActiveAppointment(tenantId, veterinarian.id(), startsAt, endsAt)) {
            throw new AppointmentTimeConflictException();
        }

        Instant now = clock.instant();
        AppointmentSummary created;
        try {
            created = repository.insertAppointment(new NewAppointmentRecord(
                    UUID.randomUUID(),
                    tenantId,
                    branch.id(),
                    branch.name(),
                    original.patientId(),
                    original.patientName(),
                    veterinarian.id(),
                    veterinarian.fullName(),
                    startsAt,
                    endsAt,
                    original.appointmentType(),
                    AppointmentStatus.PROGRAMADA.name(),
                    "Reprogramada desde inasistencia",
                    null,
                    metadata.actorUserId(),
                    now,
                    original.id()));
        } catch (DataIntegrityViolationException exception) {
            throw new AppointmentTimeConflictException();
        }

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                branch.id(),
                "APPOINTMENT",
                created.id(),
                "APPOINTMENT_NO_SHOW_RESCHEDULED",
                now,
                null,
                metadata.correlationId(),
                Map.of("originalAppointmentId", original.id().toString(), "originalStatus", original.status()),
                Map.of(
                        "appointmentId", created.id().toString(),
                        "rescheduledFromAppointmentId", original.id().toString(),
                        "branchId", branch.id().toString(),
                        "veterinarianId", veterinarian.id().toString(),
                        "startsAt", startsAt.toString(),
                        "endsAt", endsAt.toString(),
                        "status", created.status())));

        eventPublisher.publish(new AppointmentCreated(
                tenantId,
                created.id(),
                created.branchId(),
                created.patientId(),
                created.veterinarianId(),
                metadata.actorUserId(),
                created.startsAt(),
                created.endsAt(),
                created.appointmentType(),
                created.status(),
                metadata.correlationId()));

        return created;
    }

    @Override
    @Transactional
    public AppointmentSummary correctArrival(CorrectArrivalCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null || command.appointmentId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointmentId",
                    "El identificador de la cita es obligatorio.");
        }

        String trimmedReason = command.reason() == null ? "" : command.reason().trim();
        if (trimmedReason.length() < 3 || trimmedReason.length() > 500) {
            throw new InvalidAppointmentScheduleQueryException(
                    "reason",
                    "El motivo de corrección debe tener entre 3 y 500 caracteres.");
        }

        AppointmentSummary current = repository.findById(tenantId, command.appointmentId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        AppointmentStatus currentStatus = AppointmentStatus.valueOf(current.status());
        if (currentStatus != AppointmentStatus.EN_ESPERA) {
            throw new InvalidAppointmentStatusTransitionException(
                    "Solo se puede corregir el registro de llegada cuando la cita está en estado En espera.");
        }

        if (repository.hasConsultationForAppointment(tenantId, current.id())) {
            throw new InvalidAppointmentStatusTransitionException(
                    "No se puede corregir la llegada porque ya existe una consulta iniciada para esta cita.");
        }

        String previousStatusName = repository.findLatestStatusBeforeTransitionTo(
                        tenantId,
                        current.id(),
                        AppointmentStatus.EN_ESPERA.name())
                .orElse(null);

        if (!AppointmentStatus.PROGRAMADA.name().equals(previousStatusName)
                && !AppointmentStatus.CONFIRMADA.name().equals(previousStatusName)) {
            throw new InvalidAppointmentStatusTransitionException(
                    "No se pudo determinar con certeza el estado anterior a la llegada en el historial de la cita. Se conserva el estado actual.");
        }

        AppointmentStatus targetStatus = AppointmentStatus.valueOf(previousStatusName);
        Instant now = clock.instant();

        boolean updated = repository.correctArrivalConditionally(
                tenantId,
                current.id(),
                AppointmentStatus.EN_ESPERA.name(),
                targetStatus.name(),
                now);

        if (!updated) {
            if (repository.hasConsultationForAppointment(tenantId, current.id())) {
                throw new InvalidAppointmentStatusTransitionException(
                        "No se puede corregir la llegada porque ya existe una consulta iniciada para esta cita.");
            }
            throw new AppointmentConcurrentModificationException();
        }

        AppointmentSummary updatedSummary = new AppointmentSummary(
                current.id(),
                current.startsAt(),
                current.endsAt(),
                current.appointmentType(),
                targetStatus.name(),
                current.patientId(),
                current.patientName(),
                current.branchId(),
                current.branchName(),
                current.veterinarianId(),
                current.veterinarianFullName());

        repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                UUID.randomUUID(),
                tenantId,
                updatedSummary.id(),
                AppointmentStatus.EN_ESPERA.name(),
                targetStatus.name(),
                metadata.actorUserId(),
                now,
                metadata.correlationId()));

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                updatedSummary.branchId(),
                "APPOINTMENT",
                updatedSummary.id(),
                "APPOINTMENT_ARRIVAL_CORRECTED",
                now,
                null,
                metadata.correlationId(),
                Map.of("status", AppointmentStatus.EN_ESPERA.name()),
                Map.of(
                        "appointmentId", updatedSummary.id().toString(),
                        "status", targetStatus.name(),
                        "reason", trimmedReason,
                        "correctedBy", metadata.actorUserId().toString(),
                        "correctedAt", now.toString())));

        return updatedSummary;
    }

    @Override
    @Transactional
    public AppointmentSummary cancelAppointment(CancelAppointmentCommand command) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        if (command == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "reason",
                    "El motivo de cancelación es obligatorio.");
        }
        if (command.appointmentId() == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "appointmentId",
                    "El identificador de la cita es obligatorio.");
        }
        String normalizedReason = normalizeCancellationReason(command.reason());

        AppointmentSummary current = repository.findById(tenantId, command.appointmentId())
                .orElseThrow(AppointmentResourceNotFoundException::new);

        AppointmentStatus currentStatus = AppointmentStatus.valueOf(current.status());
        if (currentStatus == AppointmentStatus.CANCELADA) {
            return current;
        }

        if (currentStatus != AppointmentStatus.PROGRAMADA
                && currentStatus != AppointmentStatus.CONFIRMADA
                && currentStatus != AppointmentStatus.EN_ESPERA) {
            throw new InvalidAppointmentStatusTransitionException(
                    currentStatus.name(),
                    AppointmentStatus.CANCELADA.name());
        }

        Instant now = clock.instant();
        boolean updated = repository.cancelConditionally(
                new AppointmentScheduleRepository.CancelAppointmentMutation(
                        tenantId,
                        current.id(),
                        currentStatus.name(),
                        current.branchId(),
                        current.veterinarianId(),
                        current.startsAt(),
                        current.endsAt(),
                        normalizedReason,
                        now,
                        metadata.actorUserId()));

        if (!updated) {
            AppointmentSummary latest = repository.findById(tenantId, command.appointmentId())
                    .orElseThrow(AppointmentResourceNotFoundException::new);
            if (AppointmentStatus.CANCELADA.name().equals(latest.status())) {
                return latest;
            }
            throw new AppointmentConcurrentModificationException();
        }

        AppointmentSummary updatedSummary = new AppointmentSummary(
                current.id(),
                current.startsAt(),
                current.endsAt(),
                current.appointmentType(),
                AppointmentStatus.CANCELADA.name(),
                current.patientId(),
                current.patientName(),
                current.branchId(),
                current.branchName(),
                current.veterinarianId(),
                current.veterinarianFullName());

        repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                UUID.randomUUID(),
                tenantId,
                updatedSummary.id(),
                currentStatus.name(),
                AppointmentStatus.CANCELADA.name(),
                metadata.actorUserId(),
                now,
                metadata.correlationId()));

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                updatedSummary.branchId(),
                "APPOINTMENT",
                updatedSummary.id(),
                "APPOINTMENT_CANCELLED",
                now,
                null,
                metadata.correlationId(),
                Map.of("status", currentStatus.name()),
                Map.of(
                        "appointmentId", updatedSummary.id().toString(),
                        "branchId", updatedSummary.branchId().toString(),
                        "previousStatus", currentStatus.name(),
                        "newStatus", AppointmentStatus.CANCELADA.name(),
                        "cancellationReason", normalizedReason,
                        "cancelledAt", now.toString(),
                        "cancelledBy", metadata.actorUserId().toString())));

        eventPublisher.publish(new com.petcare.enterprise.appointments.domain.AppointmentCancelled(
                tenantId,
                updatedSummary.id(),
                updatedSummary.branchId(),
                updatedSummary.patientId(),
                updatedSummary.veterinarianId(),
                currentStatus.name(),
                AppointmentStatus.CANCELADA.name(),
                metadata.actorUserId(),
                now,
                metadata.correlationId()));

        return updatedSummary;
    }

    private static String normalizeCancellationReason(String reason) {
        if (reason == null || reason.isBlank()) {
            throw new InvalidAppointmentScheduleQueryException(
                    "reason",
                    "El motivo de cancelación es obligatorio.");
        }
        String normalized = reason.trim().replaceAll("\\s+", " ");
        if (normalized.length() < 3 || normalized.length() > 500) {
            throw new InvalidAppointmentScheduleQueryException(
                    "reason",
                    "El motivo de cancelación debe tener entre 3 y 500 caracteres.");
        }
        return normalized;
    }

    private static AppointmentStatus parseAllowedTargetStatus(String currentStatus, String normalizedTarget) {
        if ("CONFIRMADA".equals(normalizedTarget)) {
            return AppointmentStatus.CONFIRMADA;
        }
        if ("EN_ESPERA".equals(normalizedTarget)) {
            return AppointmentStatus.EN_ESPERA;
        }
        if ("NO_ASISTIO".equals(normalizedTarget)) {
            return AppointmentStatus.NO_ASISTIO;
        }
        throw new InvalidAppointmentStatusTransitionException(currentStatus, normalizedTarget);
    }

    private static boolean isAllowedTransition(AppointmentStatus currentStatus, AppointmentStatus targetStatus) {
        if (currentStatus == AppointmentStatus.PROGRAMADA) {
            return targetStatus == AppointmentStatus.CONFIRMADA
                    || targetStatus == AppointmentStatus.EN_ESPERA
                    || targetStatus == AppointmentStatus.NO_ASISTIO;
        }
        if (currentStatus == AppointmentStatus.CONFIRMADA) {
            return targetStatus == AppointmentStatus.EN_ESPERA
                    || targetStatus == AppointmentStatus.NO_ASISTIO;
        }
        return false;
    }

    private static Instant resolveInstantInBranchZone(
            LocalDateTime localDateTime,
            ZoneId zoneId,
            String fieldName) {
        List<ZoneOffset> validOffsets = zoneId.getRules().getValidOffsets(localDateTime);
        if (validOffsets.isEmpty()) {
            throw new InvalidAppointmentScheduleQueryException(
                    fieldName,
                    "La hora local indicada no existe en la zona horaria de la sucursal por cambio de horario (DST).");
        }
        if (validOffsets.size() > 1) {
            throw new InvalidAppointmentScheduleQueryException(
                    fieldName,
                    "La hora local indicada es ambigua en la zona horaria de la sucursal por cambio de horario (DST).");
        }
        return ZonedDateTime.ofStrict(localDateTime, validOffsets.get(0), zoneId).toInstant();
    }

    private static LocalDateTime parseLocalDateTime(String value, String field, String errorMessage) {
        if (value == null || value.isBlank()) {
            throw new InvalidAppointmentScheduleQueryException(field, errorMessage);
        }
        String trimmed = value.trim();
        if (trimmed.endsWith("Z") || trimmed.matches(".*[+-]\\d{2}:?\\d{2}$")) {
            throw new InvalidAppointmentScheduleQueryException(
                    field,
                    "Debe enviarse hora local sin desplazamiento UTC explícito.");
        }
        try {
            return LocalDateTime.parse(trimmed);
        } catch (DateTimeParseException exception) {
            throw new InvalidAppointmentScheduleQueryException(field, errorMessage);
        }
    }

    private static String normalizeOptionalText(String value, int maxLength, String field, String message) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.length() > maxLength) {
            throw new InvalidAppointmentScheduleQueryException(field, message);
        }
        return trimmed;
    }

    private static final int MAX_DATE_RANGE_DAYS = 31;

    private static LocalDate parseRequiredIsoDate(String raw, String field, String missingMessage) {
        if (raw == null || raw.isBlank()) {
            throw new InvalidAppointmentScheduleQueryException(field, missingMessage);
        }
        String trimmed = raw.trim();
        if (!trimmed.matches("^\\d{4}-\\d{2}-\\d{2}$")) {
            throw new InvalidAppointmentScheduleQueryException(
                    field,
                    "La fecha debe tener el formato YYYY-MM-DD.");
        }
        try {
            return LocalDate.parse(trimmed);
        } catch (DateTimeParseException exception) {
            throw new InvalidAppointmentScheduleQueryException(
                    field,
                    "La fecha proporcionada no es una fecha calendario válida.");
        }
    }

    private static NormalizedAppointmentQuery normalize(AppointmentScheduleQuery query) {
        if (query == null) {
            throw new InvalidAppointmentScheduleQueryException(
                    "date",
                    "La fecha de consulta es obligatoria en formato YYYY-MM-DD.");
        }
        boolean hasStart = query.startDate() != null && !query.startDate().isBlank();
        boolean hasEnd = query.endDate() != null && !query.endDate().isBlank();
        LocalDate startDate;
        LocalDate endDate;
        if (hasStart || hasEnd) {
            startDate = parseRequiredIsoDate(
                    query.startDate(),
                    "startDate",
                    "La fecha inicial del período es obligatoria en formato YYYY-MM-DD.");
            endDate = parseRequiredIsoDate(
                    query.endDate(),
                    "endDate",
                    "La fecha final del período es obligatoria en formato YYYY-MM-DD.");
            if (endDate.isBefore(startDate)) {
                throw new InvalidAppointmentScheduleQueryException(
                        "endDate",
                        "La fecha final del período no puede ser anterior a la fecha inicial.");
            }
            if (java.time.temporal.ChronoUnit.DAYS.between(startDate, endDate) > MAX_DATE_RANGE_DAYS) {
                throw new InvalidAppointmentScheduleQueryException(
                        "endDate",
                        "El período consultado no puede superar " + (MAX_DATE_RANGE_DAYS + 1) + " días.");
            }
        } else {
            LocalDate parsedDate = parseRequiredIsoDate(
                    query.date(),
                    "date",
                    "La fecha de consulta es obligatoria en formato YYYY-MM-DD.");
            startDate = parsedDate;
            endDate = parsedDate;
        }

        UUID branchId = parseOptionalUuid(
                query.branchId(),
                "branchId",
                "El identificador de sucursal no es un UUID válido.");
        UUID veterinarianId = parseOptionalUuid(
                query.veterinarianId(),
                "veterinarianId",
                "El identificador de veterinario no es un UUID válido.");
        UUID patientId = parseOptionalUuid(
                query.patientId(),
                "patientId",
                "El identificador de paciente no es un UUID válido.");

        if (query.page() < 0) {
            throw new InvalidAppointmentScheduleQueryException(
                    "page",
                    "El número de página no puede ser negativo.");
        }
        if (query.size() < 1 || query.size() > MAX_PAGE_SIZE) {
            throw new InvalidAppointmentScheduleQueryException(
                    "size",
                    "El tamaño de página debe estar entre 1 y " + MAX_PAGE_SIZE + ".");
        }

        String normalizedDirection = (query.direction() == null || query.direction().isBlank())
                ? "asc"
                : query.direction().trim().toLowerCase(Locale.ROOT);
        if (!"asc".equals(normalizedDirection) && !"desc".equals(normalizedDirection)) {
            throw new InvalidAppointmentScheduleQueryException(
                    "direction",
                    "La dirección de ordenamiento no está permitida.");
        }

        String normalizedStatus = null;
        if (query.status() != null && !query.status().isBlank()) {
            try {
                normalizedStatus = AppointmentStatus.valueOf(query.status().trim().toUpperCase(Locale.ROOT)).name();
            } catch (IllegalArgumentException exception) {
                throw new InvalidAppointmentScheduleQueryException("status", "El estado de cita no está permitido.");
            }
        }

        String normalizedSearch = (query.search() == null || query.search().isBlank())
                ? null
                : query.search().trim();

        return new NormalizedAppointmentQuery(
                startDate,
                endDate,
                branchId,
                veterinarianId,
                patientId,
                query.page(),
                query.size(),
                "asc".equals(normalizedDirection),
                normalizedStatus,
                normalizedSearch);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<AppointmentConsultationContext> findForConsultation(UUID tenantId, UUID appointmentId) {
        Objects.requireNonNull(tenantId, "tenantId is required");
        Objects.requireNonNull(appointmentId, "appointmentId is required");

        Optional<AppointmentSummary> found = repository.findById(tenantId, appointmentId);
        if (found.isEmpty()) {
            return Optional.empty();
        }
        AppointmentSummary current = found.get();
        Optional<BranchOption> branchOption = repository.findActiveBranchById(tenantId, current.branchId());
        boolean branchActive = branchOption.isPresent();
        String branchTimeZone = branchOption.map(BranchOption::timeZone).orElse(DEFAULT_REFERENCE_ZONE.getId());
        Optional<VeterinarianEligibility> vetEligibility = repository.findActiveUserEligibility(
                tenantId,
                current.veterinarianId(),
                current.branchId());
        boolean vetActiveAndAssigned = vetEligibility
                .map(e -> e.hasVeterinarianRole() && e.assignedToBranch())
                .orElse(false);

        return Optional.of(new AppointmentConsultationContext(
                current.id(),
                tenantId,
                current.branchId(),
                current.branchName(),
                branchTimeZone,
                branchActive,
                current.patientId(),
                current.veterinarianId(),
                current.veterinarianFullName(),
                vetActiveAndAssigned,
                current.status(),
                current.startsAt(),
                current.endsAt()));
    }

    private boolean isAppointmentFromPastBranchDay(UUID tenantId, UUID branchId, Instant startsAt, Instant now) {
        if (startsAt == null) {
            return false;
        }
        ZoneId branchZone = repository.findActiveBranchById(tenantId, branchId)
                .map(BranchOption::timeZone)
                .map(tz -> {
                    try {
                        return ZoneId.of(tz);
                    } catch (Exception ignored) {
                        return DEFAULT_REFERENCE_ZONE;
                    }
                })
                .orElse(DEFAULT_REFERENCE_ZONE);
        return startsAt.atZone(branchZone).toLocalDate().isBefore(now.atZone(branchZone).toLocalDate());
    }

    @Override
    @Transactional
    public boolean startAttention(StartAppointmentAttentionCommand command) {
        Objects.requireNonNull(command, "command is required");
        boolean updated = repository.updateStatusConditionally(
                command.tenantId(),
                command.appointmentId(),
                AppointmentStatus.EN_ESPERA.name(),
                AppointmentStatus.EN_ATENCION.name(),
                command.occurredAt());
        if (!updated) {
            return false;
        }

        repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                UUID.randomUUID(),
                command.tenantId(),
                command.appointmentId(),
                AppointmentStatus.EN_ESPERA.name(),
                AppointmentStatus.EN_ATENCION.name(),
                command.actorUserId(),
                command.occurredAt(),
                command.correlationId()));

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                command.tenantId(),
                command.actorUserId(),
                command.branchId(),
                "APPOINTMENT",
                command.appointmentId(),
                "APPOINTMENT_STATUS_CHANGED",
                command.occurredAt(),
                null,
                command.correlationId(),
                Map.of("status", AppointmentStatus.EN_ESPERA.name()),
                Map.of(
                        "appointmentId", command.appointmentId().toString(),
                        "branchId", command.branchId().toString(),
                        "previousStatus", AppointmentStatus.EN_ESPERA.name(),
                        "newStatus", AppointmentStatus.EN_ATENCION.name())));
        return true;
    }

    @Override
    @Transactional
    public boolean finalizeAttention(FinalizeAppointmentAttentionCommand command) {
        Objects.requireNonNull(command, "command is required");
        boolean updated = repository.updateStatusConditionally(
                command.tenantId(),
                command.appointmentId(),
                AppointmentStatus.EN_ATENCION.name(),
                AppointmentStatus.FINALIZADA.name(),
                command.occurredAt());
        if (!updated) {
            return false;
        }

        repository.insertStatusHistory(new AppointmentStatusHistoryRecord(
                UUID.randomUUID(),
                command.tenantId(),
                command.appointmentId(),
                AppointmentStatus.EN_ATENCION.name(),
                AppointmentStatus.FINALIZADA.name(),
                command.actorUserId(),
                command.occurredAt(),
                command.correlationId()));

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                command.tenantId(),
                command.actorUserId(),
                command.branchId(),
                "APPOINTMENT",
                command.appointmentId(),
                "APPOINTMENT_STATUS_CHANGED",
                command.occurredAt(),
                null,
                command.correlationId(),
                Map.of("status", AppointmentStatus.EN_ATENCION.name()),
                Map.of(
                        "appointmentId", command.appointmentId().toString(),
                        "branchId", command.branchId().toString(),
                        "previousStatus", AppointmentStatus.EN_ATENCION.name(),
                        "newStatus", AppointmentStatus.FINALIZADA.name())));
        return true;
    }

    private static UUID parseOptionalUuid(String value, String field, String errorMessage) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return UUID.fromString(value.trim());
        } catch (IllegalArgumentException exception) {
            throw new InvalidAppointmentScheduleQueryException(field, errorMessage);
        }
    }
}
