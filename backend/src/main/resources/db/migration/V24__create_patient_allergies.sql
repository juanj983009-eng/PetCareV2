-- V24: Alergias estructuradas del paciente (Fase 1)
-- Conserva medical_records.allergies intacto como texto historico de solo lectura.

CREATE TABLE patient_allergies (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    allergy_type VARCHAR(30) NOT NULL,
    allergen VARCHAR(150) NOT NULL,
    reaction VARCHAR(250),
    severity VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVA',
    notes TEXT,
    recorded_by UUID NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_allergies_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_allergies_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_allergies_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_allergies_updated_by_tenant
        FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_allergies_type CHECK (
        allergy_type IN ('MEDICAMENTO', 'ALIMENTO', 'AMBIENTAL', 'CONTACTO', 'OTRO', 'DESCONOCIDO')
    ),
    CONSTRAINT ck_patient_allergies_allergen_not_blank CHECK (
        btrim(allergen) <> '' AND length(btrim(allergen)) <= 150
    ),
    CONSTRAINT ck_patient_allergies_reaction_length CHECK (
        reaction IS NULL OR length(btrim(reaction)) <= 250
    ),
    CONSTRAINT ck_patient_allergies_severity CHECK (
        severity IN ('LEVE', 'MODERADA', 'SEVERA', 'DESCONOCIDA')
    ),
    CONSTRAINT ck_patient_allergies_status CHECK (
        status IN ('ACTIVA', 'RESUELTA', 'DESCARTADA')
    ),
    CONSTRAINT ck_patient_allergies_notes_length CHECK (
        notes IS NULL OR length(notes) <= 2000
    )
);

CREATE INDEX idx_patient_allergies_tenant_patient_recorded
    ON patient_allergies (tenant_id, patient_id, recorded_at DESC, id);

CREATE INDEX idx_patient_allergies_tenant_patient_status
    ON patient_allergies (tenant_id, patient_id, status);
