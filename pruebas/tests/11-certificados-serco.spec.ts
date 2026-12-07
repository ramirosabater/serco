import { test, expect, sinAvisoDeError } from './ayuda'

// Solo mira: no emite certificados (los números son correlativos y no vuelven atrás)
test('certificados de Serco: número de la hoja para emitir y reimprimir uno emitido sobre la hoja preimpresa', async ({ page }) => {
  await page.goto('/certificados-serco')
  await expect(page.getByRole('heading', { name: 'Certificados de Serco' })).toBeVisible()
  await sinAvisoDeError(page)
  await expect(page.getByLabel('Número de la hoja preimpresa')).toHaveValue(/^\d+$/)   // propone el siguiente
  await page.getByRole('tab', { name: 'Emitidos' }).click()
  await page.locator('tr.fila').first().click()
  await expect(page).toHaveURL(/\/certificados-serco\/\d+$/)
  await expect(page.getByRole('heading', { name: /Certificado \d+ - \d{7}/ })).toBeVisible()
  // sobre la hoja preimpresa apaisada: el fondo solo en pantalla y los datos del generador en su lugar
  await expect(page.locator('.hoja.apaisada img.guia')).toBeVisible()
  await expect(page.locator('.hoja.apaisada .fd').first()).not.toBeEmpty()
  await expect(page.getByText(/Imprimí en A4 horizontal/)).toBeVisible()
})

test('libros rubricados: número de registro y columnas del Access', async ({ page }) => {
  await page.goto('/reportes/provincial')
  await expect(page.getByLabel('Nº de registro inicial')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Libro rubricado/ })).toBeVisible()
  await sinAvisoDeError(page)
  await page.goto('/reportes/nacional')
  await expect(page.getByRole('heading', { name: /Libro de manifiestos de Nación/ })).toBeVisible()
  await page.goto('/reportes/transporte')
  await expect(page.getByRole('heading', { name: /Libro de manifiestos del transporte/ })).toBeVisible()
})
