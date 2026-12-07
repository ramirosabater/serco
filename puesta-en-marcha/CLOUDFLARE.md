# Control de Cloudflare en el ingreso (Turnstile)

El ingreso y "Olvidé mi contraseña" piden el control "no soy un robot" de Cloudflare. Supabase verifica ese control en cada
inicio de sesión y cada pedido de contraseña, así que un robot no puede probar contraseñas ni mandar mails en cantidad.
Casi siempre se resuelve solo (aparece un tilde verde); a veces pide tocar una casilla.

**El orden importa.** Si se activa en Supabase (paso 5) antes de que la web publicada tenga el control (paso 4), nadie puede entrar.

## 1. Crear el control en Cloudflare

1. Entrar a https://dash.cloudflare.com (crear la cuenta si no hay; es gratis) → **Turnstile** → **Add widget**.
2. Nombre: `Gestión Serco`. Hostnames: `sercosa.netlify.app`. Widget mode: **Managed**. Pre-clearance: **No**.
3. Al crear, muestra dos claves: **Site Key** (pública, va en la web) y **Secret Key** (secreta, va en Supabase).
   Dejá la página abierta o anotalas en un lugar seguro. No las pegues en el chat ni en un mail.

## 2. Clave para las pruebas automáticas (GitHub)

Con el control activo, las pruebas de GitHub ya no pueden entrar por la pantalla de ingreso: entran con la clave de servicio.

1. Supabase → **Project Settings → API Keys** → copiar la clave `service_role` (o la "secret key").
2. GitHub → repositorio `serco` → **Settings → Secrets and variables → Actions → New repository secret**:
   nombre `SUPABASE_SERVICE_ROLE_KEY`, valor: esa clave.
3. Copiar el archivo de las pruebas automáticas (GitHub no deja cambiarlo desde acá). En cmd:
   ```
   copy /Y C:\Apps\sgrp2\puesta-en-marcha\pruebas-github.yml C:\Apps\sgrp2\.github\workflows\pruebas.yml
   ```

## 3. Publicar la función de usuarios

"Restablecer contraseña" (en Configuración y en la ficha del cliente) ahora sale por la función `usuarios`, que no necesita el control.
En `C:\Apps\sgrp2`:
```
npx supabase functions deploy usuarios --project-ref cohvhjodbzuqbcynfrrc --use-api
```

## 4. Poner la Site Key en Netlify y publicar

1. Netlify → sitio `sercosa` → **Site configuration → Environment variables → Add a variable**:
   clave `VITE_TURNSTILE_SITEKEY`, valor: la **Site Key** del paso 1.
2. Hacer el `git push` de estos cambios (o, si ya está hecho, **Deploys → Trigger deploy → Deploy site**).
3. Abrir https://sercosa.netlify.app en una ventana privada: debajo de la contraseña tiene que aparecer el control de Cloudflare.
   Si no aparece, no sigas con el paso 5.

## 5. Activarlo en Supabase

Supabase → **Authentication → Attack Protection** (en algunas versiones: Authentication → Settings → Bot and Abuse Protection) →
**Enable CAPTCHA protection** → proveedor **Turnstile by Cloudflare** → pegar la **Secret Key** del paso 1 → **Save**.

## 6. Probar

- Entrar con tu usuario.
- En el ingreso, "Olvidé mi contraseña" con tu mail: tiene que llegar el mail.
- En Configuración → Usuarios, "Restablecer contraseña" a otro usuario.
- En GitHub → Actions, la corrida de las pruebas tiene que dar el tilde verde.

## Si algo sale mal

Para volver atrás al instante: Supabase → Authentication → Attack Protection → destildar **Enable CAPTCHA protection** → Save.
El sistema vuelve a entrar sin el control (aunque se vea en pantalla, no se exige).
