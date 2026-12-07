# Foto de la semana por mail (viernes 17 h)

Un mail tipo tablero, todos los viernes a las 17 (hora de Argentina), con la semana de lunes a viernes comparada con la anterior:
manifiestos, toneladas, clientes, viajes, manifiestos por día, qué se retiró, los clientes con más retiros,
cómo quedó el circuito (sin ingreso, en planta, en viaje, certificados al cliente por emitir) y los vencimientos.

## 1. Base de datos

En el SQL Editor de Supabase, abrir `actualizaciones/2026-12-07-resumen-semanal.sql` y tocar **Run**. Al final dice una de tres cosas:

- **"Programado: resumen-semanal…"**: listo, seguí con el paso 2.
- **"Falta activar las extensiones pg_cron y pg_net"**: Database → Extensions → activar `pg_cron` y `pg_net`, y volver a correr el archivo.
- **"Faltan los secretos project_url y service_role_key en el Vault"**: cargarlos una sola vez con esto en el SQL Editor
  (la clave es la `service_role` de Project Settings → API Keys → Legacy API Keys; queda guardada cifrada en Supabase):
  ```sql
  select vault.create_secret('https://cohvhjodbzuqbcynfrrc.supabase.co', 'project_url');
  select vault.create_secret('PEGAR_ACA_LA_CLAVE_SERVICE_ROLE', 'service_role_key');
  ```
  Después borrá esas dos líneas del editor (para que la clave no quede en el historial de consultas) y volvé a correr el archivo.

Para ver que quedó programado: `select jobname, schedule from cron.job;` tiene que mostrar `resumen-semanal | 0 20 * * 5`
(20:00 UTC = 17:00 de Argentina, los viernes).

## 2. Publicar la función de avisos

En `C:\Apps\sgrp2`:
```
npx supabase functions deploy avisos --project-ref cohvhjodbzuqbcynfrrc --use-api
```

## 3. Destinatarios y prueba

1. En el sistema: **Configuración → Parámetros → "Mails que reciben la foto de la semana (viernes 17 h)"**: los mails separados por coma. Guardar.
2. **Configuración → Avisos por mail**:
   - **"Mandarme la foto de la semana"**: te llega solo a vos, con "Prueba" en el asunto.
   - **"Mandarla ahora a todos"**: la manda ya a los mails del parámetro, igual que el viernes.
   De lunes a jueves muestra la semana pasada completa; viernes, sábado y domingo, la semana en curso.

Para que llegue a cualquier mail, los avisos tienen que salir por Gmail (ver MAILS-GMAIL.md). Con el remitente de prueba
de Resend (`onboarding@resend.dev`) solo llega al mail de la cuenta de Resend.

## Para cambiar el día o la hora

En el SQL Editor (la hora va en UTC: Argentina + 3):
```sql
select cron.alter_job((select jobid from cron.job where jobname = 'resumen-semanal'), schedule := '0 20 * * 5');
```
Para apagarlo: `select cron.unschedule('resumen-semanal');`, o dejar vacío el parámetro de los mails.
