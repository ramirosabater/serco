# Módulo de mantenimiento vehicular

Después de entrar con usuario y contraseña, quien tiene más de un módulo ve la pantalla **"Elegí un área"**:
Residuos peligrosos o Mantenimiento vehicular. Arriba a la derecha, el botón **Módulos** vuelve a esa pantalla.
Al abrir el sistema de nuevo en la misma PC, arranca en el último módulo usado.

## Quién entra

- **Administradores:** a todos los módulos.
- **Operadores y consulta:** a los que tengan tildados en **Configuración → Usuarios → Módulos**. Por defecto, solo residuos.
- Para el encargado de taller o administración: rol **Operador** y tildar **Mantenimiento vehicular** (y destildar residuos si no lo usa).
- Los clientes del portal no entran a mantenimiento.

## Qué tiene

| Pantalla | Para qué |
|---|---|
| **Tablero** | Service vencido y próximo, órdenes abiertas, repuestos bajo el mínimo y gasto del mes por vehículo. |
| **Vehículos** | Alta de camionetas y autos; los camiones de la flota se traen con **"Traer camiones de la flota"**. En la ficha: plan de service, órdenes, km y combustible, consumo y gasto por mes. |
| **Plan de service** | Por vehículo: cada tarea (aceite, filtros, frenos…) con cada cuántos km y/o días, y cuándo se hizo la última vez. Vence lo que llegue primero. **"Cargar un plan típico"** lo arma de una para ajustarlo. Avisa con 1.000 km o 15 días de anticipación (parámetros `mant_aviso_km` y `mant_aviso_dias`). |
| **Órdenes de trabajo** | Service (preventivo) o reparación (falla). Se abre, se cargan los repuestos y lo que se hizo, mano de obra y factura del taller, y se cierra. Al cerrarla, las tareas del plan tildadas quedan hechas con el km y la fecha de la orden. |
| **Km y combustible** | Carga rápida de odómetro, litros, importe y estación. El km actual de cada vehículo es el mayor cargado. |
| **Repuestos** | Stock, mínimo, último costo y ubicación. Las compras suman; lo usado en una orden resta. |
| **Proveedores** | Talleres, repuestos, gomerías y estaciones, con lo gastado en el año. |

Todo queda en **Logs del sistema**.

## Puesta en marcha

1. En el SQL Editor de Supabase: `actualizaciones/2026-12-25-mantenimiento.sql` → **Run** (se puede correr más de una vez).
2. Publicar la función de usuarios (para invitar con módulos):
   ```
   npx supabase functions deploy usuarios --project-ref cohvhjodbzuqbcynfrrc --use-api
   ```
3. `git push`.
4. Configuración → Usuarios: tildar **Mantenimiento vehicular** a quien corresponda.
5. Mantenimiento → Vehículos → **Traer camiones de la flota** y cargar las camionetas y autos.
