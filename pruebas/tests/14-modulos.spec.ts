import { test, expect } from './ayuda'

// Módulos: el usuario de las pruebas es operador y entra solo a residuos (el de siempre).
// Sin el módulo de mantenimiento habilitado, no lo ve ni puede entrar escribiendo la dirección.
test('módulos: sin mantenimiento habilitado, /mantenimiento vuelve al tablero de residuos', async ({ page }) => {
  await page.goto('/mantenimiento')
  await expect(page.getByRole('heading', { name: 'Tablero' })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
})

test('módulos: con un solo módulo, la pantalla de módulos lleva directo y no hay botón "Módulos"', async ({ page }) => {
  await page.goto('/inicio')
  await expect(page.getByRole('heading', { name: 'Tablero' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Módulos/ })).toHaveCount(0)
})

test('módulos: sin seguridad e higiene habilitado, /seguridad vuelve al tablero de residuos', async ({ page }) => {
  await page.goto('/seguridad')
  await expect(page.getByRole('heading', { name: 'Tablero' })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
})

test('retiros: la programación abre desde el menú (solo mira, no carga nada)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /^Retiros/ }).click()
  await expect(page.getByRole('heading', { name: 'Programación de retiros' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Pedidos sin fecha/ })).toBeVisible()
})
