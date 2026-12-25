# Programación de retiros (módulo de residuos)

Lo que pasa **antes** del paso 1: el pedido del cliente, la fecha, el camión y el chofer, y la hoja de ruta.
Se entra por **Retiros** en el menú de residuos (el número marca los pedidos que esperan fecha).

## Cómo se usa

1. **Pedidos sin fecha:** los que carga la oficina ("Nuevo retiro", sin fecha) y los que piden los clientes desde el portal. "Programar" le pone fecha, camión y chofer.
2. **Les toca por frecuencia:** los clientes con frecuencia fija (cada 7, 15, 30 días…) a los que les toca en los próximos 7 días. "Programar" crea el retiro.
3. **Retiros del día**, por camión y en orden (con ▲▼ se cambia el orden):
   - **Hoja de ruta** para imprimir, con un QR que abre el recorrido en Google Maps.
   - **Mandar por WhatsApp**: arma el mensaje con los retiros del día y el recorrido, para mandárselo al chofer.
   - **Emitir manifiesto**: abre el paso 1 con el cliente, la dirección, el camión, el chofer y las corrientes ya puestos. Al emitirlo, el retiro queda **con manifiesto**.
   - **Avisar al cliente**: le manda un mail con la fecha del retiro.
   - **No se hizo** o **Cancelar**, con el motivo.
4. Si se emite un manifiesto sin pasar por acá, el sistema lo enlaza solo con el retiro programado de ese cliente (dos días antes o después). Si se anula el manifiesto, el retiro vuelve a programado.
5. **Clientes con frecuencia fija:** cada cuántos días se retira cada uno. La próxima fecha se corre sola con cada manifiesto.

## Portal del cliente

En **Pedir un retiro** el cliente elige la dirección, la fecha que le queda bien, el horario, qué hay para retirar (corriente y cantidad aproximada), contenedores y observaciones. Ve sus pedidos y puede cancelar los que todavía no tienen fecha.

## Parámetros

- `mails_pedidos_retiro`: los mails de Serco que reciben el aviso cuando un cliente pide un retiro por el portal.
- `ret_origen_ruta`: la dirección de salida de los camiones (por ejemplo, la de la planta), para armar el recorrido.
