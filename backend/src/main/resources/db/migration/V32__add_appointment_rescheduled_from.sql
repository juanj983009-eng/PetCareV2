ALTER TABLE appointments
    ADD COLUMN rescheduled_from_appointment_id UUID,
    ADD CONSTRAINT fk_appointments_rescheduled_from_tenant
        FOREIGN KEY (tenant_id, rescheduled_from_appointment_id)
        REFERENCES appointments (tenant_id, id);

CREATE INDEX idx_appointments_tenant_rescheduled_from
    ON appointments (tenant_id, rescheduled_from_appointment_id)
    WHERE rescheduled_from_appointment_id IS NOT NULL;
