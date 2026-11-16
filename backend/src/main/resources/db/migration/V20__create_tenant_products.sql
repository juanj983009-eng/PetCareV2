CREATE TABLE products (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    sku VARCHAR(80) NOT NULL,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(80) NOT NULL,
    type VARCHAR(30) NOT NULL,
    unit_of_measure VARCHAR(30) NOT NULL,
    requires_batch BOOLEAN NOT NULL DEFAULT false,
    requires_prescription BOOLEAN NOT NULL DEFAULT false,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_products_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_products_tenant_sku UNIQUE (tenant_id, sku),
    CONSTRAINT ck_products_sku_not_blank CHECK (btrim(sku) <> '' AND length(sku) <= 80),
    CONSTRAINT ck_products_name_not_blank CHECK (btrim(name) <> '' AND length(name) <= 180),
    CONSTRAINT ck_products_category_not_blank CHECK (btrim(category) <> '' AND length(category) <= 80),
    CONSTRAINT ck_products_type CHECK (type IN ('MEDICAMENTO', 'INSUMO', 'PRODUCTO')),
    CONSTRAINT ck_products_unit_not_blank CHECK (btrim(unit_of_measure) <> '' AND length(unit_of_measure) <= 30)
);

CREATE INDEX idx_products_tenant_name ON products (tenant_id, name ASC);
CREATE INDEX idx_products_tenant_category ON products (tenant_id, category ASC);
CREATE INDEX idx_products_tenant_type ON products (tenant_id, type);
CREATE INDEX idx_products_tenant_active ON products (tenant_id, active);

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000720', 'PRODUCT_READ', 'Consultar catálogo de productos del tenant', 'INVENTORY', now()),
    ('00000000-0000-4000-8000-000000000721', 'PRODUCT_CREATE', 'Registrar productos en el catálogo del tenant', 'INVENTORY', now()),
    ('00000000-0000-4000-8000-000000000722', 'PRODUCT_UPDATE', 'Editar productos en el catálogo del tenant', 'INVENTORY', now())
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION ensure_tenant_system_roles(target_tenant_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO roles (id, tenant_id, name, description, system, created_at) VALUES
        (gen_random_uuid(), target_tenant_id, 'ADMINISTRADOR', 'Administración del tenant', true, now()),
        (gen_random_uuid(), target_tenant_id, 'VETERINARIO', 'Atención clínica veterinaria', true, now()),
        (gen_random_uuid(), target_tenant_id, 'RECEPCIONISTA', 'Atención y recepción', true, now()),
        (gen_random_uuid(), target_tenant_id, 'ALMACEN', 'Gestión operativa de almacén', true, now())
    ON CONFLICT DO NOTHING;

    INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
    SELECT r.tenant_id, r.id, p.id, now()
    FROM roles r
    JOIN permissions p ON
        (upper(r.name) = 'ADMINISTRADOR' AND p.code IN (
            'DASHBOARD_VIEW','USER_READ','USER_MANAGE','ROLE_READ','ROLE_MANAGE',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE'
        ))
        OR (upper(r.name) = 'RECEPCIONISTA' AND p.code IN (
            'DASHBOARD_VIEW',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL'
        ))
        OR (upper(r.name) = 'VETERINARIO' AND p.code IN (
            'DASHBOARD_VIEW',
            'PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','CONSULTATION_CREATE',
            'CONSULTATION_READ','CONSULTATION_UPDATE','CONSULTATION_FINALIZE',
            'PRODUCT_READ'
        ))
        OR (upper(r.name) = 'ALMACEN' AND p.code IN (
            'DASHBOARD_VIEW',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE'
        ))
    WHERE r.tenant_id = target_tenant_id AND r.system = true
    ON CONFLICT DO NOTHING;
END;
$$;

SELECT ensure_tenant_system_roles(id) FROM tenants;
