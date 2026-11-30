$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env.demo"
$composeFile = Join-Path $projectRoot "compose.demo.yaml"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker no está disponible. Inicia Docker Desktop e inténtalo nuevamente."
}
if (-not (Test-Path -LiteralPath $envFile)) {
    throw "Falta .env.demo; no se ejecuta la carga de datos."
}

$envMap = @{}
Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') {
        $envMap[$matches[1].Trim()] = $matches[2].Trim()
    }
}

$pgUser = if ($envMap.ContainsKey("POSTGRES_USER") -and $envMap["POSTGRES_USER"]) { $envMap["POSTGRES_USER"] } else { "petcare_demo" }
$pgDb = if ($envMap.ContainsKey("POSTGRES_DB") -and $envMap["POSTGRES_DB"]) { $envMap["POSTGRES_DB"] } else { "petcare_demo" }

$sql = @'
DO $$
DECLARE
    v_tenant_id UUID;
    v_branch_id UUID;
    v_admin_id UUID;
    v_owner_id UUID;
BEGIN
    SELECT id INTO v_tenant_id FROM tenants ORDER BY created_at ASC LIMIT 1;
    SELECT id INTO v_branch_id FROM branches WHERE tenant_id = v_tenant_id AND active = true ORDER BY created_at ASC LIMIT 1;
    SELECT id INTO v_admin_id FROM users WHERE tenant_id = v_tenant_id ORDER BY created_at ASC LIMIT 1;
    SELECT id INTO v_owner_id FROM owners WHERE tenant_id = v_tenant_id ORDER BY created_at ASC LIMIT 1;

    -- 1. Completar hasta 28 pacientes (conservando los 20 existentes, incluidos Luna DEMO y Milo DEMO)
    INSERT INTO patients (id, tenant_id, owner_id, name, species, breed, sex, birth_date, color, sterilized, status)
    VALUES
        ('d0000000-0000-4000-8000-000000000001', v_tenant_id, v_owner_id, 'Thor', 'CANINO', 'Bulldog Francés', 'MACHO', CURRENT_DATE - INTERVAL '3 years', 'Atigrado', true, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000002', v_tenant_id, v_owner_id, 'Cleo', 'FELINO', 'Bengalí', 'HEMBRA', CURRENT_DATE - INTERVAL '8 months', 'Dorado moteado', false, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000003', v_tenant_id, v_owner_id, 'Bimba', 'CANINO', 'Cocker Spaniel', 'HEMBRA', CURRENT_DATE - INTERVAL '4 years', 'Canela', true, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000004', v_tenant_id, v_owner_id, 'Loki', 'FELINO', 'Maine Coon', 'MACHO', CURRENT_DATE - INTERVAL '2 years', 'Naranja atigrado', true, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000005', v_tenant_id, v_owner_id, 'Maya', 'CANINO', 'Border Collie', 'HEMBRA', CURRENT_DATE - INTERVAL '5 years', 'Blanco y negro', true, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000006', v_tenant_id, v_owner_id, 'Koda', 'CANINO', 'Husky Siberiano', 'MACHO', CURRENT_DATE - INTERVAL '3 years', 'Gris y blanco', false, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000007', v_tenant_id, v_owner_id, 'Pelusa', 'OTRO', 'Conejo Holland Lop', 'HEMBRA', CURRENT_DATE - INTERVAL '1 year', 'Blanco crema', false, 'ACTIVO'),
        ('d0000000-0000-4000-8000-000000000008', v_tenant_id, v_owner_id, 'Tito', 'FELINO', 'Persa', 'MACHO', CURRENT_DATE - INTERVAL '6 years', 'Gris humo', true, 'ACTIVO')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO medical_records (id, tenant_id, patient_id, created_at)
    SELECT gen_random_uuid(), v_tenant_id, p.id, now()
    FROM patients p
    WHERE p.tenant_id = v_tenant_id
      AND p.id IN (
          'd0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000002',
          'd0000000-0000-4000-8000-000000000003','d0000000-0000-4000-8000-000000000004',
          'd0000000-0000-4000-8000-000000000005','d0000000-0000-4000-8000-000000000006',
          'd0000000-0000-4000-8000-000000000007','d0000000-0000-4000-8000-000000000008'
      )
      AND NOT EXISTS (SELECT 1 FROM medical_records mr WHERE mr.patient_id = p.id);

    -- Nota clínica de demostración para Luna DEMO (expediente completo)
    INSERT INTO patient_clinical_notes (id, tenant_id, patient_id, branch_id, author_user_id, note_type, content, created_at)
    VALUES (
        'e1000000-0000-4000-8000-000000000001',
        v_tenant_id,
        '34fd524c-2235-41bf-b4b3-738fc7908b8c',
        v_branch_id,
        v_admin_id,
        'EVOLUCION',
        'Paciente estable tras esquema preventivo. Buen apetito, hidratación normal y sin reacciones adversas.',
        now() - INTERVAL '2 days'
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. Completar hasta 28 productos entre medicamentos, vacunas, insumos y alimentos
    INSERT INTO products (id, tenant_id, sku, name, category, type, unit_of_measure, requires_batch, requires_prescription, active)
    VALUES
        ('f1000000-0000-4000-8000-000000000001', v_tenant_id, 'DEMO-MED-006', 'Enrofloxacina 50 mg (DEMO)', 'FARMACIA', 'MEDICAMENTO', 'TABLETA', true, true, true),
        ('f1000000-0000-4000-8000-000000000002', v_tenant_id, 'DEMO-MED-007', 'Metronidazol 250 mg (DEMO)', 'FARMACIA', 'MEDICAMENTO', 'TABLETA', true, true, true),
        ('f1000000-0000-4000-8000-000000000003', v_tenant_id, 'DEMO-MED-008', 'Prednisolona 20 mg (DEMO)', 'FARMACIA', 'MEDICAMENTO', 'TABLETA', true, true, true),
        ('f1000000-0000-4000-8000-000000000004', v_tenant_id, 'DEMO-MED-009', 'Omeprazol Inyectable 40 mg (DEMO)', 'FARMACIA', 'MEDICAMENTO', 'FRASCO', true, true, true),
        ('f1000000-0000-4000-8000-000000000005', v_tenant_id, 'DEMO-MED-010', 'Tramadol Gotas 100 mg/mL (DEMO)', 'FARMACIA', 'MEDICAMENTO', 'FRASCO', true, true, true),
        ('f1000000-0000-4000-8000-000000000006', v_tenant_id, 'DEMO-VAC-001', 'Vacuna Antirrábica Canina/Felina (DEMO)', 'VACUNAS', 'MEDICAMENTO', 'DOSIS', true, false, true),
        ('f1000000-0000-4000-8000-000000000007', v_tenant_id, 'DEMO-VAC-002', 'Vacuna Triple Felina (DEMO)', 'VACUNAS', 'MEDICAMENTO', 'DOSIS', true, false, true),
        ('f1000000-0000-4000-8000-000000000008', v_tenant_id, 'DEMO-VAC-003', 'Vacuna Tos de las Perreras (DEMO)', 'VACUNAS', 'MEDICAMENTO', 'DOSIS', true, false, true),
        ('f1000000-0000-4000-8000-000000000009', v_tenant_id, 'DEMO-INS-006', 'Sutura Absorbible 3-0 (DEMO)', 'INSUMOS', 'INSUMO', 'SOBRE', true, false, true),
        ('f1000000-0000-4000-8000-000000000010', v_tenant_id, 'DEMO-INS-007', 'Equipo de Venoclisis (DEMO)', 'INSUMOS', 'INSUMO', 'UNIDAD', true, false, true),
        ('f1000000-0000-4000-8000-000000000011', v_tenant_id, 'DEMO-INS-008', 'Alcohol Antiséptico 70% 1L (DEMO)', 'INSUMOS', 'INSUMO', 'FRASCO', false, false, true),
        ('f1000000-0000-4000-8000-000000000012', v_tenant_id, 'DEMO-ALI-001', 'Alimento Gastrointestinal Canino 2 kg (DEMO)', 'ALIMENTO', 'PRODUCTO', 'BOLSA', true, false, true),
        ('f1000000-0000-4000-8000-000000000013', v_tenant_id, 'DEMO-ALI-002', 'Alimento Hipoalergénico Canino 2 kg (DEMO)', 'ALIMENTO', 'PRODUCTO', 'BOLSA', true, false, true),
        ('f1000000-0000-4000-8000-000000000014', v_tenant_id, 'DEMO-ALI-003', 'Alimento Urinario Felino 1.5 kg (DEMO)', 'ALIMENTO', 'PRODUCTO', 'BOLSA', true, false, true)
    ON CONFLICT (tenant_id, sku) DO NOTHING;

    -- Ajustar stock mínimo en productos existentes para variedad real entre Normal, Bajo, Crítico y Agotado
    UPDATE branch_inventories bi
    SET minimum_stock = CASE p.sku
        WHEN 'DEMO-ART-001' THEN 15.000  -- 14 vs 15 => BAJO
        WHEN 'DEMO-ART-002' THEN 10.000  -- 16 vs 10 => NORMAL
        WHEN 'DEMO-ART-003' THEN 15.000  -- 12 vs 15 => BAJO
        WHEN 'DEMO-INS-001' THEN 20.000  -- 40 vs 20 => NORMAL
        WHEN 'DEMO-INS-002' THEN 30.000  -- 25 vs 30 => BAJO
        WHEN 'DEMO-INS-003' THEN 20.000  -- 50 vs 20 => NORMAL
        WHEN 'DEMO-INS-004' THEN 15.000  -- 35 vs 15 => NORMAL
        WHEN 'DEMO-MED-001' THEN 15.000  -- Amoxicilina: NORMAL con saldo alto
        WHEN 'DEMO-MED-002' THEN 10.000  -- NORMAL
        WHEN 'DEMO-MED-003' THEN 20.000  -- 15 vs 20 => BAJO
        WHEN 'DEMO-MED-004' THEN 10.000  -- NORMAL
        WHEN 'DEMO-MED-005' THEN 10.000  -- NORMAL
        ELSE bi.minimum_stock
    END
    FROM products p
    WHERE bi.tenant_id = v_tenant_id
      AND bi.branch_id = v_branch_id
      AND bi.product_id = p.id;
END $$;
'@

$sql | docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb
if ($LASTEXITCODE -ne 0) {
    throw "Error aplicando carga base SQL en petcare_demo."
}

# 3. Registrar entradas autorizadas vía API (idempotente: solo si el lote o stock no existe aún)
$loginBody = @{
    clinicSlug = $envMap['PETCARE_BOOTSTRAP_TENANT_SLUG']
    email = $envMap['PETCARE_BOOTSTRAP_ADMIN_EMAIL']
    password = $envMap['PETCARE_BOOTSTRAP_ADMIN_PASSWORD']
} | ConvertTo-Json

$auth = Invoke-RestMethod -Uri "http://localhost:18080/api/v1/auth/login" -Method Post -ContentType "application/json" -Body $loginBody
$hdr = @{ Authorization = "Bearer $($auth.accessToken)" }
$branchId = (& docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb -t -A -c "SELECT id FROM branches WHERE active = true ORDER BY created_at ASC LIMIT 1;").Trim()

function Ensure-Entry([string]$sku, [decimal]$qty, [string]$batchNumber, [int]$daysOffset, [string]$notes) {
    $prodId = (& docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb -t -A -c "SELECT id FROM products WHERE sku = '$sku' LIMIT 1;").Trim()
    if (-not $prodId) { return }
    if ($batchNumber) {
        $exists = (& docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb -t -A -c "SELECT count(*) FROM product_batches WHERE branch_id = '$branchId' AND product_id = '$prodId' AND batch_number = '$batchNumber';").Trim()
        if ([int]$exists -gt 0) { return }
    } else {
        $exists = (& docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb -t -A -c "SELECT count(*) FROM branch_inventories WHERE branch_id = '$branchId' AND product_id = '$prodId';").Trim()
        if ([int]$exists -gt 0) { return }
    }

    $expDate = (Get-Date).AddDays($daysOffset).ToString("yyyy-MM-dd")
    $bodyObj = @{
        branchId = $branchId
        productId = $prodId
        quantity = $qty
        notes = $notes
    }
    if ($batchNumber) {
        $bodyObj.batchNumber = $batchNumber
        $bodyObj.expirationDate = $expDate
    }
    $json = $bodyObj | ConvertTo-Json -Compress
    $utf8Bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    try {
        Invoke-RestMethod -Uri "http://localhost:18080/api/v1/inventory/entries" -Method Post -Headers $hdr -ContentType "application/json; charset=utf-8" -Body $utf8Bytes | Out-Null
    } catch {
        $errBody = ""
        if ($_.Exception.Response) {
            $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            $errBody = $reader.ReadToEnd()
        }
        throw "Error en entrada SKU=$sku ($batchNumber): $errBody"
    }
}

# Segundo lote vigente para Amoxicilina (multi-lote + saldo amplio para dispensar en presentación)
Ensure-Entry "DEMO-MED-001" 24 "LOT-AMOX-2026B" 180 "Reposición lote vigente para presentación"

# Variedad de existencias y vencimientos relativos al día de la demo
Ensure-Entry "DEMO-MED-006" 30 "LOT-ENRO-26A" 150 "Ingreso Enrofloxacina"
Ensure-Entry "DEMO-MED-007" 8  "LOT-METR-26A" 14  "Lote próximo a vencer"
Ensure-Entry "DEMO-MED-008" 2  "LOT-PRED-26A" 120 "Stock crítico"
Ensure-Entry "DEMO-MED-009" 4  "LOT-OMEP-26A" 18  "Stock bajo y próximo a vencer"
Ensure-Entry "DEMO-VAC-001" 25 "LOT-RAB-26A"  240 "Vacuna antirrábica lote A"
Ensure-Entry "DEMO-VAC-001" 10 "LOT-RAB-26B"  15  "Vacuna antirrábica lote B próximo a vencer"
Ensure-Entry "DEMO-VAC-002" 3  "LOT-TRIF-26A" 90  "Stock crítico vacuna felina"
Ensure-Entry "DEMO-INS-006" 18 "LOT-SUT-26A"  300 "Suturas quirúrgicas"
Ensure-Entry "DEMO-INS-007" 6  "LOT-VENO-26A" 200 "Stock bajo venoclisis"
Ensure-Entry "DEMO-INS-008" 12 $null          0   "Alcohol antiséptico sin lote"
Ensure-Entry "DEMO-ALI-001" 10 "LOT-ALIG-26A" 120 "Alimento gastrointestinal"
Ensure-Entry "DEMO-ALI-002" 2  "LOT-ALIH-26A" 85  "Stock crítico alimento hipoalergénico"

# Configurar mínimos, agotados (0) y lotes vencidos (fechas relativas negativas) de forma idempotente
$postSql = @'
DO $$
DECLARE
    v_tenant_id UUID;
    v_branch_id UUID;
    v_admin_id UUID;
    v_prod_id UUID;
    v_batch_id UUID;
BEGIN
    SELECT id INTO v_tenant_id FROM tenants ORDER BY created_at ASC LIMIT 1;
    SELECT id INTO v_branch_id FROM branches WHERE tenant_id = v_tenant_id AND active = true ORDER BY created_at ASC LIMIT 1;
    SELECT id INTO v_admin_id FROM users WHERE tenant_id = v_tenant_id ORDER BY created_at ASC LIMIT 1;

    -- Mínimos para distribuir Normal / Bajo / Crítico
    UPDATE branch_inventories bi
    SET minimum_stock = CASE p.sku
        WHEN 'DEMO-MED-006' THEN 10.000 -- 30 vs 10 => NORMAL
        WHEN 'DEMO-MED-007' THEN 10.000 -- 8 vs 10 => BAJO + prox vencer
        WHEN 'DEMO-MED-008' THEN 10.000 -- 2 vs 10 => CRITICO
        WHEN 'DEMO-MED-009' THEN 10.000 -- 4 vs 10 => BAJO + prox vencer
        WHEN 'DEMO-VAC-001' THEN 10.000 -- 35 vs 10 => NORMAL + multi-lote + prox vencer
        WHEN 'DEMO-VAC-002' THEN 12.000 -- 3 vs 12 => CRITICO
        WHEN 'DEMO-INS-006' THEN 8.000  -- 18 vs 8 => NORMAL
        WHEN 'DEMO-INS-007' THEN 10.000 -- 6 vs 10 => BAJO
        WHEN 'DEMO-INS-008' THEN 5.000  -- 12 vs 5 => NORMAL
        WHEN 'DEMO-ALI-001' THEN 5.000  -- 10 vs 5 => NORMAL
        WHEN 'DEMO-ALI-002' THEN 10.000 -- 2 vs 10 => CRITICO
        ELSE bi.minimum_stock
    END
    FROM products p
    WHERE bi.tenant_id = v_tenant_id AND bi.branch_id = v_branch_id AND bi.product_id = p.id;

    -- Productos AGOTADO (current_stock = 0, minimum_stock = 5)
    INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock)
    SELECT gen_random_uuid(), v_tenant_id, v_branch_id, p.id, 0.000, 5.000
    FROM products p
    WHERE p.tenant_id = v_tenant_id AND p.sku IN ('DEMO-MED-010', 'DEMO-VAC-003', 'DEMO-INS-005')
      AND NOT EXISTS (
          SELECT 1 FROM branch_inventories bi
          WHERE bi.tenant_id = v_tenant_id AND bi.branch_id = v_branch_id AND bi.product_id = p.id
      );

    -- Producto con lote VENCIDO (DEMO-ALI-003)
    SELECT id INTO v_prod_id FROM products WHERE tenant_id = v_tenant_id AND sku = 'DEMO-ALI-003' LIMIT 1;
    IF v_prod_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM product_batches WHERE branch_id = v_branch_id AND product_id = v_prod_id AND batch_number = 'LOT-ALIU-EXP'
    ) THEN
        v_batch_id := gen_random_uuid();
        INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock)
        VALUES (gen_random_uuid(), v_tenant_id, v_branch_id, v_prod_id, 4.000, 5.000)
        ON CONFLICT (tenant_id, branch_id, product_id) DO NOTHING;

        INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status)
        VALUES (v_batch_id, v_tenant_id, v_branch_id, v_prod_id, 'LOT-ALIU-EXP', CURRENT_DATE - INTERVAL '90 days', CURRENT_DATE - INTERVAL '12 days', 4.000, 4.000, 'VENCIDO');

        INSERT INTO inventory_movements (id, tenant_id, branch_id, product_id, batch_id, type, quantity, sign, occurred_at, reference_type, user_id, notes)
        VALUES (gen_random_uuid(), v_tenant_id, v_branch_id, v_prod_id, v_batch_id, 'ENTRADA', 4.000, 1, now() - INTERVAL '90 days', 'COMPRA', v_admin_id, 'Lote histórico vencido (DEMO)');
    END IF;
END $$;
'@

$postSql | docker compose --project-name petcare-demo --env-file $envFile -f $composeFile exec -T postgres psql -U $pgUser -d $pgDb
if ($LASTEXITCODE -ne 0) {
    throw "Error aplicando configuración final de existencias y vencimientos en petcare_demo."
}

Write-Output "Carga de demostración completada sin duplicados."
