-- V23: Registrar consumo por prescripcion (HU-030)
-- Permite asociar medicamentos de la prescripcion al catalogo de productos para dispensacion,
-- y registra los movimientos de salida y lotes consumidos al finalizar la consulta.

-- 1. Ampliar prescription_items con datos de producto, cantidad solicitada y lote especificado
ALTER TABLE prescription_items
    ADD COLUMN product_id UUID,
    ADD COLUMN dispense_quantity NUMERIC(12, 3),
    ADD COLUMN specified_batch_id UUID,
    ADD COLUMN dispensed BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN dispensed_at TIMESTAMPTZ;

ALTER TABLE prescription_items
    ADD CONSTRAINT fk_prescription_items_product
        FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE prescription_items
    ADD CONSTRAINT fk_prescription_items_specified_batch
        FOREIGN KEY (tenant_id, specified_batch_id)
        REFERENCES product_batches (tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE prescription_items
    ADD CONSTRAINT ck_prescription_items_dispense_quantity
        CHECK (
            (product_id IS NULL AND dispense_quantity IS NULL AND specified_batch_id IS NULL)
            OR
            (product_id IS NOT NULL AND dispense_quantity IS NOT NULL AND dispense_quantity > 0)
        );

CREATE INDEX idx_prescription_items_tenant_product
    ON prescription_items (tenant_id, product_id);

CREATE INDEX idx_prescription_items_tenant_batch
    ON prescription_items (tenant_id, specified_batch_id);

-- 2. Tabla prescription_item_dispensations para trazabilidad de cada movimiento y lote consumido por linea de prescripcion
CREATE TABLE prescription_item_dispensations (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    prescription_item_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_id UUID,
    quantity NUMERIC(12, 3) NOT NULL,
    inventory_movement_id UUID NOT NULL,
    dispensed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_prescription_item_dispensations_tenant_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_prescription_item_dispensations_tenant
        FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_prescription_item_dispensations_item
        FOREIGN KEY (tenant_id, prescription_item_id)
        REFERENCES prescription_items (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_prescription_item_dispensations_branch
        FOREIGN KEY (tenant_id, branch_id)
        REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_prescription_item_dispensations_product
        FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_prescription_item_dispensations_batch
        FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_prescription_item_dispensations_movement
        FOREIGN KEY (tenant_id, inventory_movement_id)
        REFERENCES inventory_movements (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_prescription_item_dispensations_quantity_positive
        CHECK (quantity > 0)
);

CREATE INDEX idx_dispensations_tenant_item
    ON prescription_item_dispensations (tenant_id, prescription_item_id);

CREATE INDEX idx_dispensations_tenant_branch_product
    ON prescription_item_dispensations (tenant_id, branch_id, product_id);

CREATE INDEX idx_dispensations_tenant_movement
    ON prescription_item_dispensations (tenant_id, inventory_movement_id);
