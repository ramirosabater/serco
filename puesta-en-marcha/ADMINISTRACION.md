# Módulo de administración

Compras, facturas y pagos a proveedores, y facturación de los retiros de residuos con factura electrónica de ARCA.
Se entra desde la pantalla de módulos (tarjeta **Administración**).

## Quién entra

- **Administradores:** a todo, y aprueban compras.
- **Administración:** rol **Operador** con el módulo **Administración** tildado (Configuración → Usuarios).
- **Dueño o gerencia:** además, tildar **"Aprueba compras"** (aparece al tildar el módulo). Solo ellos y los administradores aprueban o rechazan solicitudes.
- Para que alguien de taller o planta **pida** compras: módulo Administración con rol Operador (puede pedir; no aprueba).

## Compras

1. **Solicitud:** qué hace falta, para qué área o vehículo y con qué urgencia. Si es un repuesto del stock de mantenimiento, se elige.
2. **Aprobación:** el dueño o la gerencia la aprueba o la rechaza (con el motivo).
3. **Orden de compra:** desde la solicitud aprobada ("Armar la orden de compra"): proveedor, precios sin IVA, IVA por renglón. Se imprime.
4. **Recepción:** lo que llegó (todo o en partes) con el remito. **Lo que es repuesto entra solo al stock** con el costo de la orden.
5. **Factura del proveedor:** número, fecha, vencimiento (sale del plazo de pago del proveedor), neto, IVA y percepciones.
6. **Pago:** transferencia, cheque, eCheq o efectivo; se elige qué facturas cancela (o queda a cuenta).

En **Proveedores** está la cuenta corriente: facturado, pagado, saldo y vencido. El tablero muestra lo que vence en los próximos 7 días.

## Facturación de los retiros

1. **Precios** (sin IVA): lista general y precios especiales por cliente, con fecha de vigencia.
   - Por kg, litro o m³ según corriente (o "cualquier corriente").
   - Por retiro (cada manifiesto es un retiro).
   - Por contenedor (tal cual se escribe en el manifiesto: tambor, bolsón, batea).
   - Abono mensual. **Con abono, la lista general no se usa para ese cliente:** valen sus precios especiales y lo demás va incluido ($ 0).
2. **Liquidación:** cliente y período (por defecto, el mes anterior). Junta los manifiestos sin facturar (sin anulados ni formularios de viaje) y les pone los precios. Si falta un precio, avisa y no deja guardar. **Un manifiesto no se liquida dos veces.**
3. Queda en **borrador**: se pueden corregir cantidades y precios o agregar otro concepto.
4. **Emitir factura electrónica:** factura **A** para responsables inscriptos y monotributistas, **B** para exentos y consumidores finales (C si Serco fuera monotributista). Concepto servicios, con el período facturado y el vencimiento de pago.
5. Una factura emitida **no se borra**: se anula con **nota de crédito** por el total, y los manifiestos quedan libres para liquidarlos de nuevo.

La condición frente al IVA de cada cliente se tomó de lo que traía el Access; revisala en Altas → Generadores si alguna sale mal.

## Factura electrónica: qué tiene que tramitar Serco

Todo se hace con la clave fiscal de Serco (nivel 3) en https://auth.afip.gob.ar. **El certificado y la clave privada no se mandan por mail ni por chat.**

### Primero: ambiente de pruebas (homologación)

1. En la PC, generar la clave privada y el pedido de certificado (PowerShell, con OpenSSL; viene con Git para Windows):
   ```
   cd C:\serco-arca
   & "C:\Program Files\Git\usr\bin\openssl.exe" genrsa -out serco.key 2048
   & "C:\Program Files\Git\usr\bin\openssl.exe" req -new -key serco.key -subj "/C=AR/O=SERCO AMBIENTAL SA/CN=gestion-serco/serialNumber=CUIT 30XXXXXXXXX" -out serco.csr
   ```
   (con el CUIT de Serco, sin guiones). `serco.key` es la clave privada: guardarla bien y no compartirla.
2. ARCA → servicio **"WSASS - Autogestión Certificados Homologación"** (si no aparece, agregarlo en "Administrador de relaciones de clave fiscal").
   - "Nuevo certificado": nombre `gestion-serco`, pegar el contenido de `serco.csr` → copiar el certificado que devuelve y guardarlo como `serco-homo.crt`.
   - "Crear autorización a servicio": elegir el certificado y el servicio **wsfe**.
3. Cargar los dos archivos como secretos en Supabase (en `C:\Apps\sgrp2`):
   ```
   $c = [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\serco-arca\serco-homo.crt"))
   npx supabase secrets set --project-ref cohvhjodbzuqbcynfrrc ARCA_CERT=$c
   $k = [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\serco-arca\serco.key"))
   npx supabase secrets set --project-ref cohvhjodbzuqbcynfrrc ARCA_KEY=$k
   cls
   ```
   (confirmar con **Yes** cada uno).
4. Configuración → Parámetros: CUIT de Serco, domicilio, ingresos brutos, inicio de actividades y **punto de venta** (en homologación puede ser cualquiera, por ejemplo 1). Ambiente: **Homologación**.
5. Administración → Facturas → **"Probar la conexión con ARCA"**. Después, emitir una factura de una liquidación de prueba: sale con la marca "SIN VALIDEZ FISCAL".

### Después: producción (facturas reales)

1. ARCA → **"Administración de puntos de venta y domicilios"** → dar de alta un punto de venta nuevo del tipo **"RECE para aplicativo y web services"** (no el de factura en línea).
2. ARCA → **"Administración de Certificados Digitales"** → agregar alias `gestion-serco`, subir el mismo `serco.csr` y descargar el certificado (`serco-prod.crt`).
3. ARCA → **"Administrador de relaciones de clave fiscal"** → nueva relación → servicio **"Facturación electrónica" (wsfe)** → representante: el certificado `gestion-serco`.
4. Volver a cargar `ARCA_CERT` con `serco-prod.crt` (como en el paso 3 de arriba; la clave privada es la misma).
5. Configuración → Parámetros: el punto de venta nuevo y Ambiente **Producción**. Probar la conexión y emitir la primera factura real.

## Puesta en marcha

1. SQL Editor de Supabase: `actualizaciones/2026-12-25-administracion.sql` → **Run** (después del de mantenimiento).
2. Publicar las funciones:
   ```
   npx supabase functions deploy usuarios facturar --project-ref cohvhjodbzuqbcynfrrc --use-api
   ```
3. `git push`.
4. Configuración → Usuarios: tildar **Administración** y **Aprueba compras** a quien corresponda.
5. Cargar los precios (Administración → Precios) y los proveedores.
