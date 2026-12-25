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
