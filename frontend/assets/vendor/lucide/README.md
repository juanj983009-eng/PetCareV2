# Lucide Icons — PetCare Enterprise

- **Versión de origen:** `1.76.0`
- **Licencia:** ISC (consultar archivo `LICENSE` en este directorio)
- **Repositorio oficial:** https://github.com/lucide-icons/lucide
- **Sitio web:** https://lucide.dev

## Arquitectura de integración en PetCare Enterprise

PetCare Enterprise integra los iconos de Lucide como **SVGs vectoriales inline semánticos** directamente en las plantillas HTML y componentes del frontend.

### Ventajas técnicas y de rendimiento:
1. **Cero JS bloqueante:** No requiere descargar, parsear ni ejecutar un bundle JavaScript de ~500 KB (`lucide.min.js`), eliminando overhead de red y tiempo de CPU en tiempo de carga.
2. **Estilizado nativo con CSS:** Cada icono hereda el color del texto mediante `currentColor`, y su trazo (`stroke-width: 1.75 - 2`) y dimensiones (`16x16`, `18x18`, `20x20`) se controlan mediante tokens CSS del sistema de diseño Stitch (`--pc-icon-*`, `.pc-icon`, `.pc-nav-icon`).
3. **Accesibilidad WCAG 2.1 AA:** Todos los iconos decorativos portan `aria-hidden="true"`, y los controles interactivos cuentan con `aria-label` o texto accesible complementario, cumpliendo las directrices de contraste y nombres accesibles.
4. **Sin dependencias externas ni CDNs:** Toda la iconografía reside en los recursos locales versionados, asegurando funcionamiento autónomo, reproducible y seguro en entornos aislados o sin conexión a internet.

## Catálogo de iconos utilizados

| Icono Lucide | Nombre conceptual | Uso en PetCare |
|---|---|---|
| `layout-dashboard` / `grid` | Dashboard / Inicio | Navegación principal, encabezado de métricas |
| `calendar` / `clock` | Agenda de citas | Acceso a agenda, horarios de consulta, filtros |
| `clipboard-list` / `folder-heart` | Pacientes / Fichas | Directorio de pacientes, historial clínico |
| `users` / `user-check` | Propietarios / Personal | Gestión de clientes, directorio de usuarios del sistema |
| `shield` / `shield-check` | Roles y permisos | Panel de administración de permisos y RBAC |
| `boxes` / `package` | Inventario | Catálogo de productos, control de stock y entradas |
| `log-out` | Cerrar sesión | Botón de cierre de sesión en riel y sidebar |
| `bell` | Notificaciones | Acceso a alertas y avisos del sistema |
| `search` | Búsqueda | Buscadores rápidos y filtros de tablas |
| `check-circle` | Éxito / Confirmación | Estados de citas confirmadas, alertas positivas |
| `alert-triangle` | Advertencia / Error | Mensajes de error en agenda y validaciones |
| `info` | Información | Mensajes informativos y notas contextuales |
| `chevron-right` / `chevron-left` | Flechas de dirección | Paginación y navegación entre vistas |
