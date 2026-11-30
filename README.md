<div align="center">
  <img src="frontend/assets/img/petcare-readme-banner.svg" width="860" alt="PetCare Enterprise, gestión clínica veterinaria. Recepción, agenda, consulta, receta e inventario.">
</div>

<p align="center">
  <a href="#demo-local"><img src="frontend/assets/img/btn-demo-local.svg" height="34" alt="Demo local"></a>
  <a href="#seguridad"><img src="frontend/assets/img/btn-seguridad.svg" height="34" alt="Seguridad"></a>
  <a href="#arquitectura"><img src="frontend/assets/img/btn-arquitectura.svg" height="34" alt="Arquitectura"></a>
  <a href="#desarrollo-y-pruebas"><img src="frontend/assets/img/btn-pruebas.svg" height="34" alt="Pruebas"></a>
</p>

## El recorrido de una cita

<div align="center">
  <img src="frontend/assets/img/petcare-appointment-flow.svg" width="860" alt="Flujo de una cita en PetCare Enterprise: Recepción, Agenda, Consulta, Receta e Inventario y auditoría.">
</div>

El flujo clínico conecta **Recepción**, **Agenda**, **Consulta**, **Receta** e **Inventario y auditoría**, con acceso controlado por permisos y sede:

- **Atención e historial:** consulta de antecedentes, evaluación, diagnóstico y receta médica en la misma atención.
- **Inventario por sede:** existencias, lotes, movimientos compensatorios, alertas de stock bajo y vencimientos.
- **Administración y avisos:** gestión de usuarios/roles y recordatorios internos de prevención, llegada, cancelación o reprogramación.

## Seguridad

<div align="center">
  <img src="frontend/assets/img/petcare-security-architecture.svg" width="860" alt="Arquitectura de seguridad de PetCare Enterprise: inicio de sesión y 2FA, validación JWT, roles y permisos, aislamiento por clínica y auditoría.">
</div>

- **Acceso y 2FA:** inicio de sesión por clínica, correo y contraseña; si 2FA está activa, se valida el código TOTP antes de emitir el JWT.
- **Permisos y clínica:** el backend autoriza por rol/permiso, exige ser el veterinario asignado para retomar consultas y deriva el contexto de clínica únicamente del token autenticado.
- **Auditoría y configuración:** registro append-only de eventos de acceso y acciones sensibles; vigencia del JWT y parámetros en [`application.yml`](backend/src/main/resources/application.yml).

## Demo local

<div align="center">
  <img src="frontend/assets/img/petcare-demo-local.svg" width="860" alt="Demo local de PetCare Enterprise en tres pasos: configurar .env.demo, iniciar la demo con Docker y acceder en localhost:18081.">
</div>

<p align="center">
  <a href="http://localhost:18081/"><img src="frontend/assets/img/btn-abrir-petcare.svg" height="36" alt="Abrir PetCare en localhost (http://localhost:18081/)"></a>
</p>

Requiere **Docker Desktop** con Docker Compose. Desde PowerShell, en la raíz del repositorio:

**1. Configura el entorno local** (copia la plantilla y completa las variables en `.env.demo`):

```powershell
Copy-Item .env.demo.example .env.demo
```

**2. Inicia la demo y verifica el estado de los contenedores:**

```powershell
.\scripts\demo-up.ps1
.\scripts\demo-status.ps1
```

**3. Accede a PetCare o detén la demo:** abre [PetCare en localhost](http://localhost:18081/) con la clínica, correo y contraseña configurados. Para detenerla conservando los datos:

```powershell
.\scripts\demo-down.ps1
```

## Arquitectura

<div align="center">
  <img src="frontend/assets/img/petcare-architecture.svg" width="860" alt="Arquitectura de PetCare Enterprise: Navegador, Nginx, Spring Security, API REST en Spring Boot, Flyway y PostgreSQL 18.">
</div>

La interfaz web usa HTML, Bootstrap 5 y JavaScript ES modules con FullCalendar para la agenda.

<div align="center">
  <img src="frontend/assets/img/petcare-repo-explorer.svg" width="860" alt="Explorador de carpetas de PetCare Enterprise: backend (API y migraciones), frontend (interfaz clínica y Nginx) y scripts (arranque y respaldos).">
</div>

Carpetas principales: **[`backend/`](backend/)** (API REST, seguridad y migraciones) · **[`frontend/`](frontend/)** (interfaz clínica y Nginx) · **[`scripts/`](scripts/)** (arranque, estado y respaldos).

## Desarrollo y pruebas

<div align="center">
  <img src="frontend/assets/img/petcare-dev-tests.svg" width="860" alt="Desarrollo, pruebas y respaldos en PetCare Enterprise: Docker Compose, Maven Wrapper con JUnit 5, ArchUnit y Testcontainers, y scripts PowerShell de respaldo PostgreSQL.">
</div>

**Requisitos:** **Java 17** para el backend y **Docker Desktop** en ejecución para levantar contenedores y ejecutar pruebas de integración con Testcontainers. Los archivos `.env` y `.env.demo` se mantienen fuera de Git.

**1. Entorno normal con Docker Compose** (interfaz en el puerto **8081**):

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

**2. Suite de pruebas del backend:**

```powershell
Set-Location backend
.\mvnw.cmd test
```

**3. Respaldos locales en Windows** (la demo usa un volumen PostgreSQL independiente):

<p align="center">
  <a href="scripts/backup-postgres.ps1"><img src="frontend/assets/img/btn-backup-postgres.svg" height="36" alt="Script de respaldo (scripts/backup-postgres.ps1)"></a>
  <a href="scripts/verify-restore.ps1"><img src="frontend/assets/img/btn-verify-restore.svg" height="36" alt="Verificar restauración (scripts/verify-restore.ps1)"></a>
</p>
