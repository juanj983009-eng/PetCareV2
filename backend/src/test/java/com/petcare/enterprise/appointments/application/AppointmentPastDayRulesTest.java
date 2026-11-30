package com.petcare.enterprise.appointments.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.petcare.enterprise.appointments.application.AppointmentConsultationGateway.AppointmentConsultationContext;
import com.petcare.enterprise.appointments.application.AppointmentConsultationGateway.FinalizeAppointmentAttentionCommand;
import com.petcare.enterprise.appointments.application.AppointmentConsultationGateway.StartAppointmentAttentionCommand;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.AppointmentStatusHistoryRecord;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.NewAppointmentRecord;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.RescheduleAppointmentMutation;
import com.petcare.enterprise.appointments.application.AppointmentScheduleRepository.VeterinarianEligibility;
import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.AppointmentSummary;
import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.BranchOption;
import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.CorrectArrivalCommand;
import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.RescheduleAppointmentCommand;
import com.petcare.enterprise.appointments.application.AppointmentScheduleUseCase.UpdateAppointmentStatusCommand;
import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.application.ConsultationEventPublisher;
import com.petcare.enterprise.clinical.application.ConsultationRepository;
import com.petcare.enterprise.clinical.application.ConsultationRepository.ActivePatientMedicalRecord;
import com.petcare.enterprise.clinical.application.ConsultationService;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase;
import com.petcare.enterprise.tenancy.application.AuthenticatedTenant;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.lang.reflect.Proxy;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class AppointmentPastDayRulesTest {

    private static final UUID TENANT_ID = UUID.randomUUID();
    private static final UUID ACTOR_ID = UUID.randomUUID();
    private static final UUID BRANCH_ID = UUID.randomUUID();
    private static final UUID PATIENT_ID = UUID.randomUUID();
    private static final UUID APPT_ID = UUID.randomUUID();

    // 2026-11-26T22:00:00-05:00 -> 2026-11-27T03:00:00Z (still Nov 26 in Lima, Nov 27 in UTC)
    private static final Instant LIMA_NOW = Instant.parse("2026-11-27T03:00:00Z");

    private static TenantContext tenantContext() {
        AuthenticatedTenant tenant = new AuthenticatedTenant(TENANT_ID, ACTOR_ID, BRANCH_ID);
        return new TenantContext() {
            @Override
            public Optional<AuthenticatedTenant> currentTenant() {
                return Optional.of(tenant);
            }

            @Override
            public AuthenticatedTenant requireTenant() {
                return tenant;
            }
        };
    }

    private static AuditMetadataProvider auditProvider() {
        return () -> new AuditMetadata(TENANT_ID, ACTOR_ID, BRANCH_ID, UUID.randomUUID());
    }

    @SuppressWarnings("unchecked")
    private static <T> T noopProxy(Class<T> type) {
        return (T) Proxy.newProxyInstance(
                type.getClassLoader(),
                new Class<?>[] { type },
                (proxy, method, args) -> null);
    }

    @Test
    void blocksArrivalOnPastBranchDay_butAllowsSameDayLateArrival() {
        AppointmentSummary pastAppt = appointment("Nala", "PROGRAMADA", "2026-11-26T04:30:00Z", "2026-11-26T05:00:00Z");
        AppointmentSummary sameDayLateAppt = appointment("Milo", "PROGRAMADA", "2026-11-26T14:00:00Z", "2026-11-26T14:30:00Z");

        final AppointmentSummary[] holder = new AppointmentSummary[] { pastAppt };
        AppointmentScheduleRepository repo = stubRepo(holder, new ArrayList<>(), false, false, null);
        AppointmentScheduleService service = new AppointmentScheduleService(
                tenantContext(),
                repo,
                auditProvider(),
                record -> {},
                noopProxy(AppointmentEventPublisher.class),
                Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        assertThrows(InvalidAppointmentStatusTransitionException.class, () ->
                service.updateStatus(new UpdateAppointmentStatusCommand(APPT_ID, "EN_ESPERA")));

        holder[0] = sameDayLateAppt;
        AppointmentSummary arrived = service.updateStatus(new UpdateAppointmentStatusCommand(APPT_ID, "EN_ESPERA"));
        assertEquals("EN_ESPERA", arrived.status());
    }

    @Test
    void blocksDirectRescheduleFromEnEspera_requiringArrivalCorrectionFirst() {
        AppointmentSummary miloWaiting = appointment("Milo", "EN_ESPERA", "2026-11-25T15:00:00Z", "2026-11-25T15:30:00Z");
        final AppointmentSummary[] holder = new AppointmentSummary[] { miloWaiting };

        AppointmentScheduleRepository repo = stubRepo(holder, new ArrayList<>(), false, false, "PROGRAMADA");
        AppointmentScheduleService service = new AppointmentScheduleService(
                tenantContext(),
                repo,
                auditProvider(),
                record -> {},
                noopProxy(AppointmentEventPublisher.class),
                Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        InvalidAppointmentStatusTransitionException ex = assertThrows(
                InvalidAppointmentStatusTransitionException.class,
                () -> service.rescheduleAppointment(new RescheduleAppointmentCommand(
                        APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T10:00", "2026-11-27T10:30")));
        assertTrue(ex.getMessage().contains("llegada registrada"));
        assertEquals("EN_ESPERA", holder[0].status());
    }

    @Test
    void correctArrival_restoresProgramada_preservesHistory_andAllowsRescheduleWithConflictCheck() {
        AppointmentSummary miloWaiting = appointment("Milo", "EN_ESPERA", "2026-11-25T15:00:00Z", "2026-11-25T15:30:00Z");
        List<AppointmentStatusHistoryRecord> history = new ArrayList<>();
        // Original arrival record already in history
        history.add(new AppointmentStatusHistoryRecord(
                UUID.randomUUID(), TENANT_ID, APPT_ID, "PROGRAMADA", "EN_ESPERA",
                ACTOR_ID, Instant.parse("2026-11-25T14:55:00Z"), UUID.randomUUID()));
        List<AuditRecord> audits = new ArrayList<>();
        final AppointmentSummary[] holder = new AppointmentSummary[] { miloWaiting };

        AppointmentScheduleRepository repo = stubRepo(holder, history, false, false, "PROGRAMADA");
        AppointmentScheduleService service = new AppointmentScheduleService(
                tenantContext(),
                repo,
                auditProvider(),
                audits::add,
                noopProxy(AppointmentEventPublisher.class),
                Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        AppointmentSummary corrected = service.correctArrival(
                new CorrectArrivalCommand(APPT_ID, "Llegada registrada por error en recepción"));

        assertEquals("PROGRAMADA", corrected.status());
        assertEquals(2, history.size());
        assertEquals("PROGRAMADA", history.get(0).previousStatus());
        assertEquals("EN_ESPERA", history.get(0).newStatus());
        assertEquals("EN_ESPERA", history.get(1).previousStatus());
        assertEquals("PROGRAMADA", history.get(1).newStatus());
        assertEquals(ACTOR_ID, history.get(1).changedBy());
        assertEquals(LIMA_NOW, history.get(1).changedAt());

        assertEquals(1, audits.size());
        assertEquals("APPOINTMENT_ARRIVAL_CORRECTED", audits.get(0).action());
        assertEquals("Llegada registrada por error en recepción", audits.get(0).newData().get("reason"));
        assertEquals(ACTOR_ID.toString(), audits.get(0).newData().get("correctedBy"));
        assertEquals(LIMA_NOW.toString(), audits.get(0).newData().get("correctedAt"));

        // After correcting arrival, rescheduling succeeds (or rejects on time conflict)
        AppointmentScheduleRepository conflictRepo = stubRepo(holder, history, true, false, "PROGRAMADA");
        AppointmentScheduleService conflictService = new AppointmentScheduleService(
                tenantContext(), conflictRepo, auditProvider(), audits::add,
                noopProxy(AppointmentEventPublisher.class), Clock.fixed(LIMA_NOW, ZoneOffset.UTC));
        assertThrows(AppointmentTimeConflictException.class, () ->
                conflictService.rescheduleAppointment(new RescheduleAppointmentCommand(
                        APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T10:00", "2026-11-27T10:30")));

        AppointmentSummary rescheduled = service.rescheduleAppointment(new RescheduleAppointmentCommand(
                APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T10:00", "2026-11-27T10:30"));
        assertEquals("PROGRAMADA", rescheduled.status());
    }

    @Test
    void correctArrival_restoresConfirmada_fromHistory() {
        AppointmentSummary waitingFromConfirmed = appointment(
                "Luna", "EN_ESPERA", "2026-11-25T15:00:00Z", "2026-11-25T15:30:00Z");
        List<AppointmentStatusHistoryRecord> history = new ArrayList<>();
        final AppointmentSummary[] holder = new AppointmentSummary[] { waitingFromConfirmed };

        AppointmentScheduleRepository repo = stubRepo(holder, history, false, false, "CONFIRMADA");
        AppointmentScheduleService service = new AppointmentScheduleService(
                tenantContext(),
                repo,
                auditProvider(),
                record -> {},
                noopProxy(AppointmentEventPublisher.class),
                Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        AppointmentSummary corrected = service.correctArrival(
                new CorrectArrivalCommand(APPT_ID, "Se marcó llegada por equivocación"));

        assertEquals("CONFIRMADA", corrected.status());
        assertEquals(1, history.size());
        assertEquals("EN_ESPERA", history.get(0).previousStatus());
        assertEquals("CONFIRMADA", history.get(0).newStatus());
    }

    @Test
    void correctArrival_blocksWhenConsultationExists_orHistoryUncertain() {
        AppointmentSummary waiting = appointment("Milo", "EN_ESPERA", "2026-11-25T15:00:00Z", "2026-11-25T15:30:00Z");
        final AppointmentSummary[] holder = new AppointmentSummary[] { waiting };

        AppointmentScheduleRepository withConsultationRepo = stubRepo(holder, new ArrayList<>(), false, true, "PROGRAMADA");
        AppointmentScheduleService withConsultationService = new AppointmentScheduleService(
                tenantContext(), withConsultationRepo, auditProvider(), record -> {},
                noopProxy(AppointmentEventPublisher.class), Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        InvalidAppointmentStatusTransitionException consultationEx = assertThrows(
                InvalidAppointmentStatusTransitionException.class,
                () -> withConsultationService.correctArrival(new CorrectArrivalCommand(APPT_ID, "Motivo válido")));
        assertTrue(consultationEx.getMessage().contains("consulta iniciada"));
        assertEquals("EN_ESPERA", holder[0].status());

        AppointmentScheduleRepository uncertainHistoryRepo = stubRepo(holder, new ArrayList<>(), false, false, null);
        AppointmentScheduleService uncertainService = new AppointmentScheduleService(
                tenantContext(), uncertainHistoryRepo, auditProvider(), record -> {},
                noopProxy(AppointmentEventPublisher.class), Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        InvalidAppointmentStatusTransitionException historyEx = assertThrows(
                InvalidAppointmentStatusTransitionException.class,
                () -> uncertainService.correctArrival(new CorrectArrivalCommand(APPT_ID, "Motivo válido")));
        assertTrue(historyEx.getMessage().contains("estado anterior"));
        assertEquals("EN_ESPERA", holder[0].status());
    }

    @Test
    void blocksStartConsultationOnPastBranchDay() {
        AppointmentConsultationContext pastWaiting = new AppointmentConsultationContext(
                APPT_ID, TENANT_ID, BRANCH_ID, "Sede Principal", "America/Lima", true,
                PATIENT_ID, ACTOR_ID, "Dra. Ana", true, "EN_ESPERA",
                Instant.parse("2026-11-25T15:00:00Z"),
                Instant.parse("2026-11-25T15:30:00Z"));

        AppointmentConsultationGateway gateway = new AppointmentConsultationGateway() {
            @Override
            public Optional<AppointmentConsultationContext> findForConsultation(UUID tenantId, UUID appointmentId) {
                return Optional.of(pastWaiting);
            }

            @Override
            public boolean startAttention(StartAppointmentAttentionCommand command) {
                return true;
            }

            @Override
            public boolean finalizeAttention(FinalizeAppointmentAttentionCommand command) {
                return true;
            }
        };

        ConsultationRepository consultationRepo = (ConsultationRepository) Proxy.newProxyInstance(
                ConsultationRepository.class.getClassLoader(),
                new Class<?>[] { ConsultationRepository.class },
                (proxy, method, args) -> {
                    if ("findActivePatientMedicalRecord".equals(method.getName())) {
                        return Optional.of(new ActivePatientMedicalRecord(
                                PATIENT_ID, "Nala", UUID.randomUUID()));
                    }
                    if ("findByAppointmentId".equals(method.getName())) {
                        return Optional.empty();
                    }
                    return null;
                });

        ConsultationService consultationService = new ConsultationService(
                gateway,
                consultationRepo,
                noopProxy(InventoryConsumptionUseCase.class),
                auditProvider(),
                record -> {},
                noopProxy(ConsultationEventPublisher.class),
                Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        assertThrows(InvalidAppointmentStatusTransitionException.class, () ->
                consultationService.startFromAppointment(APPT_ID));
    }

    @Test
    void rescheduleNoShow_createsNewProgramadaWithTraceability_preservingOriginalAndCheckingConflicts() {
        AppointmentSummary noShowOriginal = appointment("Luna", "NO_ASISTIO", "2026-11-24T13:00:00Z", "2026-11-24T13:30:00Z");
        final AppointmentSummary[] holder = new AppointmentSummary[] { noShowOriginal };
        List<AuditRecord> audits = new ArrayList<>();
        List<NewAppointmentRecord> inserted = new ArrayList<>();

        AppointmentScheduleRepository conflictRepo = stubRepoWithInsert(holder, new ArrayList<>(), true, false, null, inserted);
        AppointmentScheduleService conflictService = new AppointmentScheduleService(
                tenantContext(), conflictRepo, auditProvider(), audits::add,
                noopProxy(AppointmentEventPublisher.class), Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        assertThrows(AppointmentTimeConflictException.class, () ->
                conflictService.rescheduleNoShow(new RescheduleAppointmentCommand(
                        APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T10:00", "2026-11-27T10:30")));

        AppointmentScheduleRepository okRepo = stubRepoWithInsert(holder, new ArrayList<>(), false, false, null, inserted);
        AppointmentScheduleService okService = new AppointmentScheduleService(
                tenantContext(), okRepo, auditProvider(), audits::add,
                noopProxy(AppointmentEventPublisher.class), Clock.fixed(LIMA_NOW, ZoneOffset.UTC));

        AppointmentSummary created = okService.rescheduleNoShow(new RescheduleAppointmentCommand(
                APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T10:00", "2026-11-27T10:30"));

        assertEquals("PROGRAMADA", created.status());
        assertEquals("Luna", created.patientName());
        assertEquals("NO_ASISTIO", noShowOriginal.status());
        assertEquals(1, inserted.size());
        assertEquals(APPT_ID, inserted.get(0).rescheduledFromAppointmentId());
        assertEquals(1, audits.size());
        assertEquals("APPOINTMENT_NO_SHOW_RESCHEDULED", audits.get(0).action());
        assertEquals(APPT_ID.toString(), audits.get(0).newData().get("rescheduledFromAppointmentId"));

        holder[0] = appointment("Luna", "PROGRAMADA", "2026-11-27T10:00:00Z", "2026-11-27T10:30:00Z");
        assertThrows(InvalidAppointmentStatusTransitionException.class, () ->
                okService.rescheduleNoShow(new RescheduleAppointmentCommand(
                        APPT_ID, BRANCH_ID, ACTOR_ID, "2026-11-27T11:00", "2026-11-27T11:30")));
    }

    private static AppointmentSummary appointment(String patientName, String status, String startIso, String endIso) {
        return new AppointmentSummary(
                APPT_ID,
                Instant.parse(startIso),
                Instant.parse(endIso),
                "CONSULTA",
                status,
                PATIENT_ID,
                patientName,
                BRANCH_ID,
                "Sede Principal",
                ACTOR_ID,
                "Dra. Ana");
    }

    private static AppointmentScheduleRepository stubRepo(
            AppointmentSummary[] holder,
            List<AppointmentStatusHistoryRecord> history,
            boolean hasConflict,
            boolean hasConsultation,
            String previousStatusBeforeArrival) {
        return stubRepoWithInsert(holder, history, hasConflict, hasConsultation, previousStatusBeforeArrival, new ArrayList<>());
    }

    private static AppointmentScheduleRepository stubRepoWithInsert(
            AppointmentSummary[] holder,
            List<AppointmentStatusHistoryRecord> history,
            boolean hasConflict,
            boolean hasConsultation,
            String previousStatusBeforeArrival,
            List<NewAppointmentRecord> inserted) {
        return (AppointmentScheduleRepository) Proxy.newProxyInstance(
                AppointmentScheduleRepository.class.getClassLoader(),
                new Class<?>[] { AppointmentScheduleRepository.class },
                (proxy, method, args) -> switch (method.getName()) {
                    case "findActiveBranchById" -> Optional.of(new BranchOption(BRANCH_ID, "Sede Principal", "America/Lima"));
                    case "findActiveUserEligibility" -> Optional.of(new VeterinarianEligibility(ACTOR_ID, "Dra. Ana", true, true));
                    case "hasOverlappingActiveAppointment", "hasOverlappingActiveAppointmentExcluding" -> hasConflict;
                    case "hasConsultationForAppointment" -> hasConsultation;
                    case "findLatestStatusBeforeTransitionTo" -> Optional.ofNullable(previousStatusBeforeArrival);
                    case "findById" -> Optional.ofNullable(holder[0]);
                    case "insertAppointment" -> {
                        NewAppointmentRecord rec = (NewAppointmentRecord) args[0];
                        inserted.add(rec);
                        yield new AppointmentSummary(
                                rec.id(), rec.startsAt(), rec.endsAt(), rec.appointmentType(), rec.status(),
                                rec.patientId(), rec.patientName(), rec.branchId(), rec.branchName(),
                                rec.veterinarianId(), rec.veterinarianFullName());
                    }
                    case "updateStatusConditionally", "correctArrivalConditionally" -> {
                        if (hasConsultation) {
                            yield false;
                        }
                        if (holder[0] != null) {
                            String nextStatus = (String) args[3];
                            AppointmentSummary cur = holder[0];
                            holder[0] = new AppointmentSummary(
                                    cur.id(), cur.startsAt(), cur.endsAt(), cur.appointmentType(), nextStatus,
                                    cur.patientId(), cur.patientName(), cur.branchId(), cur.branchName(),
                                    cur.veterinarianId(), cur.veterinarianFullName());
                        }
                        yield true;
                    }
                    case "rescheduleConditionally" -> {
                        RescheduleAppointmentMutation m = (RescheduleAppointmentMutation) args[0];
                        if (holder[0] != null) {
                            AppointmentSummary cur = holder[0];
                            holder[0] = new AppointmentSummary(
                                    cur.id(), m.newStartsAt(), m.newEndsAt(), cur.appointmentType(), m.newStatus(),
                                    cur.patientId(), cur.patientName(), m.newBranchId(), cur.branchName(),
                                    m.newVeterinarianId(), cur.veterinarianFullName());
                        }
                        yield true;
                    }
                    case "insertStatusHistory" -> {
                        history.add((AppointmentStatusHistoryRecord) args[0]);
                        yield null;
                    }
                    default -> null;
                });
    }
}
