# Cobranzas (módulo de administración)

Cuenta corriente de cada cliente con las facturas que emite el sistema, los cobros (recibos), las retenciones y lo vencido.
Se entra por **Administración → Cobranzas**.

## Cómo se usa

1. **Cobranzas** muestra a cada cliente con su saldo, lo vencido, la factura más vieja y el último cobro. Clic en el cliente para abrir su cuenta.
2. **Registrar un cobro:**
   - **Con qué pagó:** transferencia, depósito, cheque, eCheq o efectivo (se pueden cargar varios valores en el mismo recibo; en los cheques, la fecha de cobro).
   - **Retenciones:** las que le hizo el cliente (ingresos brutos con la provincia, Ganancias, IVA, SUSS), con el número de certificado. Suman al recibo.
   - **A qué facturas va:** el sistema propone de la más vieja a la más nueva; se puede cambiar. Lo que no se imputa queda **a cuenta**.
3. Sale el **recibo numerado** para imprimir o guardar en PDF. Un recibo no se cambia ni se borra: si hay un error, se **anula** (con el motivo) y se hace otro.
4. Si el cliente tiene plata a cuenta y aparece una factura nueva: **"Aplicar lo cobrado a cuenta a las facturas pendientes"**.
5. Las facturas anuladas con nota de crédito no cuentan.

## Aviso de facturas vencidas por mail

- **A mano**, desde la cuenta del cliente: "Mandarle el aviso de vencidas" (va al mail de Altas → Generadores). Antes se puede probar con "Mandármelo a mí".
- **Automático** de lunes a viernes a las 9:30: está **apagado** hasta que Serco lo decida. Para prenderlo, en Configuración → Parámetros:
  - `cob_aviso_vencidas` = **si**
  - `cob_aviso_cada_dias`: cada cuántos días se le repite al mismo cliente mientras siga debiendo (7).
  - `cob_mails_copia`: los mails de Serco que reciben el resumen de a quién se avisó.
  - `cob_datos_pago`: banco, CBU y alias (salen en el aviso y en el portal).
- Mientras la facturación esté en **homologación** no se le avisa a ningún cliente (las facturas de prueba no valen).

## Portal del cliente

En **Mi cuenta** el cliente ve su saldo, lo vencido, sus facturas (para descargarlas) y sus recibos. Solo ve lo de **producción**.

## Parámetros

- `cob_recibo_punto_venta`: punto de venta de los recibos (1).
- `cob_recibo_desde`: si ya usaban talonario, el número siguiente al último recibo en papel.

El recibo sale como **"X · no válido como factura"**. Si el contador de Serco lo quiere en otro formato, se ajusta.
