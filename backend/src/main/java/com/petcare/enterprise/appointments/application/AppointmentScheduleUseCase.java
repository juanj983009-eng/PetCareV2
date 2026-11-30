package com.petcare.enterprise.appointments.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface AppointmentScheduleUseCase {

    AppointmentPage listSchedule(AppointmentScheduleQuery query);

    AppointmentFilterOptions listOptions();

    default AppointmentFilterOptions listOptions(String branchId) {
        return listOptions();
    }

    AppointmentSummary createAppointment(CreateAppointmentCommand command);

    AppointmentSummary updateStatus(UpdateAppointmentStatusCommand command);

    AppointmentSummary rescheduleAppointment(RescheduleAppointmentCommand command);

    AppointmentSummary rescheduleNoShow(RescheduleAppointmentCommand command);

    AppointmentSummary cancelAppointment(CancelAppointmentCommand command);

    AppointmentSummary correctArrival(CorrectArrivalCommand command);

    AppointmentActivity getActivity(String branchId);

    record AppointmentActivity(
            String timeZone,
            LocalDate startDate,
            LocalDate endDate,
            List<AppointmentActivityDay> items) {
    }

    record AppointmentActivityDay(
            LocalDate date,
            long completedCount,
            long otherCount,
            long totalCount) {
    }

    record UpdateAppointmentStatusCommand(
            UUID appointmentId,
            String status) {
    }

    record RescheduleAppointmentCommand(
            UUID appointmentId,
            UUID branchId,
            UUID veterinarianId,
            String startsAtLocal,
            String endsAtLocal) {
    }

    record CancelAppointmentCommand(
            UUID appointmentId,
            String reason) {
    }

    record CorrectArrivalCommand(
            UUID appointmentId,
            String reason) {
    }

    record CreateAppointmentCommand(
            UUID patientId,
            UUID branchId,
            UUID veterinarianId,
            String startsAtLocal,
            String endsAtLocal,
            String appointmentType,
            String reason,
            String notes) {
    }

    record AppointmentScheduleQuery(
            String date,
            String startDate,
            String endDate,
            String branchId,
            String veterinarianId,
            String patientId,
            int page,
            int size,
            String direction,
            String status,
            String search) {
        public AppointmentScheduleQuery(String date, String startDate, String endDate, String branchId,
                String veterinarianId, String patientId, int page, int size, String direction, String status) {
            this(date, startDate, endDate, branchId, veterinarianId, patientId, page, size, direction, status, null);
        }

        public AppointmentScheduleQuery(String date, String startDate, String endDate, String branchId,
                String veterinarianId, int page, int size, String direction, String status) {
            this(date, startDate, endDate, branchId, veterinarianId, null, page, size, direction, status, null);
        }

        public AppointmentScheduleQuery(String date, String branchId, String veterinarianId,
                int page, int size, String direction, String status) {
            this(date, null, null, branchId, veterinarianId, null, page, size, direction, status, null);
        }

        public AppointmentScheduleQuery(String date, String branchId, String veterinarianId,
                int page, int size, String direction) {
            this(date, null, null, branchId, veterinarianId, null, page, size, direction, null, null);
        }
    }

    record NormalizedAppointmentQuery(
            LocalDate startDate,
            LocalDate endDate,
            UUID branchId,
            UUID veterinarianId,
            UUID patientId,
            int page,
            int size,
            boolean ascending,
            String status,
            String search) {
        public NormalizedAppointmentQuery(LocalDate startDate, LocalDate endDate, UUID branchId,
                UUID veterinarianId, UUID patientId, int page, int size, boolean ascending, String status) {
            this(startDate, endDate, branchId, veterinarianId, patientId, page, size, ascending, status, null);
        }

        public NormalizedAppointmentQuery(LocalDate startDate, LocalDate endDate, UUID branchId,
                UUID veterinarianId, int page, int size, boolean ascending, String status) {
            this(startDate, endDate, branchId, veterinarianId, null, page, size, ascending, status, null);
        }

        public NormalizedAppointmentQuery(LocalDate date, UUID branchId, UUID veterinarianId,
                int page, int size, boolean ascending, String status) {
            this(date, date, branchId, veterinarianId, null, page, size, ascending, status, null);
        }

        public NormalizedAppointmentQuery(LocalDate date, UUID branchId, UUID veterinarianId,
                int page, int size, boolean ascending) {
            this(date, date, branchId, veterinarianId, null, page, size, ascending, null, null);
        }

        public LocalDate date() {
            return startDate;
        }
    }

    record AppointmentPage(
            List<AppointmentSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages,
            long scheduledCount,
            long confirmedCount,
            long waitingCount,
            long inAttentionCount,
            long finishedCount,
            long noShowCount) {

        public AppointmentPage(
                List<AppointmentSummary> content,
                int page,
                int size,
                long totalElements,
                int totalPages,
                long scheduledCount,
                long confirmedCount,
                long waitingCount,
                long noShowCount) {
            this(
                    content,
                    page,
                    size,
                    totalElements,
                    totalPages,
                    scheduledCount,
                    confirmedCount,
                    waitingCount,
                    countByStatus(content, "EN_ATENCION"),
                    countByStatus(content, "FINALIZADA"),
                    noShowCount);
        }

        public AppointmentPage(
                List<AppointmentSummary> content,
                int page,
                int size,
                long totalElements,
                int totalPages,
                long noShowCount) {
            this(
                    content,
                    page,
                    size,
                    totalElements,
                    totalPages,
                    countByStatus(content, "PROGRAMADA"),
                    countByStatus(content, "CONFIRMADA"),
                    countByStatus(content, "EN_ESPERA"),
                    countByStatus(content, "EN_ATENCION"),
                    countByStatus(content, "FINALIZADA"),
                    noShowCount);
        }

        private static long countByStatus(List<AppointmentSummary> items, String status) {
            if (items == null) {
                return 0L;
            }
            return items.stream().filter(item -> item != null && status.equals(item.status())).count();
        }
    }

    record AppointmentSummary(
            UUID id,
            Instant startsAt,
            Instant endsAt,
            String appointmentType,
            String status,
            UUID patientId,
            String patientName,
            UUID branchId,
            String branchName,
            UUID veterinarianId,
            String veterinarianFullName) {
    }

    record AppointmentFilterOptions(
            List<BranchOption> branches,
            List<VeterinarianOption> veterinarians) {
    }

    record BranchOption(
            UUID id,
            String name,
            String timeZone) {
    }

    record VeterinarianOption(
            UUID id,
            String fullName,
            List<UUID> branchIds) {

        public VeterinarianOption(UUID id, String fullName) {
            this(id, fullName, List.of());
        }
    }
}
