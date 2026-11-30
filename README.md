<div align="center">
  <img src="frontend/assets/img/petcare-readme-banner.svg" width="860" alt="PetCare Enterprise, gestión clínica veterinaria. Recepción, agenda, consulta, receta e inventario.">
  <p><a href="#demo-local">Demo local</a> · <a href="#seguridad">Seguridad</a> · <a href="#arquitectura">Arquitectura</a> · <a href="#desarrollo-y-pruebas">Pruebas</a></p>
</div>

## El recorrido de una cita

<div align="center">
  <img src="frontend/assets/img/petcare-appointment-flow.svg" width="860" alt="Flujo de una cita en PetCare Enterprise: Recepción, Agenda, Consulta, Receta e Inventario y auditoría.">
</div>

| Área | Qué puedes hacer |
| --- | --- |
| **Recepción** | Registrar propietarios y pacientes. Agendar una cita con la sede y el veterinario asignado. |
| **Atención clínica** | Consultar el historial del paciente, registrar la evaluación y el diagnóstico, y emitir una receta. |
| **Inventario** | Consultar existencias por sucursal, gestionar lotes y revisar movimientos, stock bajo y vencimientos. |
| **Administración** | Gestionar usuarios, roles y permisos de la clínica. |

Los avisos internos muestran recordatorios preventivos y cambios de Agenda: llegada del paciente, cancelación y reprogramación. El acceso se controla por permisos y sede.

## Seguridad

<div align="center">
  <img src="frontend/assets/img/petcare-security-architecture.svg" width="860" alt="Arquitectura de seguridad de PetCare Enterprise: inicio de sesión y 2FA, validación JWT, roles y permisos, aislamiento por clínica y auditoría.">
</div>

| Control | Implementación |
| --- | --- |
| **Inicio de sesión** | Identificador de clínica, correo y contraseña. Si 2FA está activa, se verifica el código de la app autenticadora antes de emitir el JWT de acceso. |
| **JWT** | Spring Security verifica la firma, el emisor y la expiración. La vigencia local predeterminada es de una hora. |
| **Permisos** | El backend autoriza las operaciones según los roles y permisos de la cuenta. Retomar una consulta también exige ser el veterinario asignado. |
| **Aislamiento** | El backend obtiene la clínica de la identidad autenticada y limita las operaciones a ese contexto. |
| **Auditoría** | Se registran eventos de autenticación y operaciones sensibles, como cambios de permisos y acciones clínicas. |

Configuración de seguridad y expiración del JWT en [`application.yml`](backend/src/main/resources/application.yml).

## Demo local

<div align="center">
  <img src="frontend/assets/img/petcare-demo-local.svg" width="860" alt="Pasos para ejecutar la demo local de PetCare Enterprise con Docker: configurar .env.demo, ejecutar demo-up.ps1, verificar demo-status.ps1 y abrir localhost:18081.">
</div>

Necesitas **Docker Desktop** con Docker Compose. Desde PowerShell, en la raíz del repositorio:

```powershell
Copy-Item .env.demo.example .env.demo
```

Completa los valores locales en `.env.demo` y levanta la demo:

```powershell
.\scripts\demo-up.ps1
.\scripts\demo-status.ps1
```

Abre [PetCare en localhost](http://localhost:18081/) e inicia sesión con la clínica, correo y contraseña configurados. Para detener los servicios conservando los datos, ejecuta `.\scripts\demo-down.ps1`.

## Arquitectura

<div align="center">
  <img src="frontend/assets/img/petcare-architecture.svg" width="860" alt="Arquitectura de PetCare Enterprise: Navegador, Nginx, Spring Security, API REST en Spring Boot, Flyway y PostgreSQL 18.">
</div>

El backend es un monolito modular con dominios para identidad, clínicas, agenda, atención clínica, inventario y auditoría. La interfaz usa HTML, Bootstrap y JavaScript, con FullCalendar para la agenda.

| Carpeta | Contenido |
| --- | --- |
| [backend/](backend/) | API, autorización, lógica de negocio y migraciones |
| [frontend/](frontend/) | Interfaz y configuración de Nginx |
| [scripts/](scripts/) | Arranque, estado, respaldo y restauración local |

## Desarrollo y pruebas

<div align="center">
  <img src="frontend/assets/img/petcare-dev-tests.svg" width="860" alt="Entorno de desarrollo y pruebas de PetCare Enterprise: Docker Compose, Java 17, Maven Wrapper, JUnit 5, ArchUnit y Testcontainers PostgreSQL.">
</div>

Para el entorno habitual, copia `.env.example` a `.env` y ejecuta `docker compose up -d --build`. La interfaz usa el puerto **8081** por defecto. Los archivos de entorno locales se mantienen fuera de Git.

El backend incluye Maven Wrapper y requiere Java 17. Las pruebas de integración con Testcontainers requieren Docker en ejecución.

```powershell
Set-Location backend
.\mvnw.cmd test
```

La demo usa un volumen PostgreSQL independiente. Los scripts [de respaldo](scripts/backup-postgres.ps1) y [de verificación de restauración](scripts/verify-restore.ps1) permiten comprobar los respaldos locales en Windows.
