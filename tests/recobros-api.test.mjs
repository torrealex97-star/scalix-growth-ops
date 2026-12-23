import assert from 'node:assert/strict'
import test from 'node:test'
import {
  apiActiva,
  cabecerasApi,
  leerResultadosApi,
  payloadEstado,
  payloadExportacion,
  validarConfigApi,
} from '../lib/recovery/api.ts'

const UUID_A = '11111111-1111-1111-1111-111111111111'
const UUID_B = '22222222-2222-2222-2222-222222222222'

test('interruptor API: apagado por defecto y solo se enciende con 1 o true', () => {
  assert.equal(apiActiva({}), false)
  assert.equal(apiActiva({ RECOBROS_API_ACTIVA: '0' }), false)
  assert.equal(apiActiva({ RECOBROS_API_ACTIVA: 'sí' }), false)
  assert.equal(apiActiva({ RECOBROS_API_ACTIVA: '1' }), true)
  assert.equal(apiActiva({ RECOBROS_API_ACTIVA: ' TRUE ' }), true)
})

test('config API: exige HTTPS y rechaza hosts locales o privados', () => {
  assert.equal(validarConfigApi({}).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'http://api.agencia.com' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://localhost:3000' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://127.0.0.1' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://192.168.1.10' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://169.254.169.254' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://[::1]' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://usuario:clave@api.agencia.com' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com?x=1' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'ftp://api.agencia.com' }).ok, false)
})

test('config API: normaliza URL, rutas por defecto, cabecera y token', () => {
  const ok = validarConfigApi({
    baseUrl: 'https://api.agencia.com/v1/',
    token: '  token-secreto  ',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.config.baseUrl, 'https://api.agencia.com/v1')
  assert.equal(ok.config.exportPath, '/export')
  assert.equal(ok.config.statusPath, '/status')
  assert.equal(ok.config.authHeader, 'Authorization')
  assert.equal(ok.token, 'token-secreto')

  const personalizada = validarConfigApi({
    baseUrl: 'https://api.agencia.com',
    exportPath: '/cases/',
    statusPath: '/cases/status',
    authHeader: 'X-Api-Key',
  })
  assert.equal(personalizada.ok, true)
  assert.equal(personalizada.config.exportPath, '/cases')
  assert.equal(personalizada.config.statusPath, '/cases/status')
  assert.equal(personalizada.config.authHeader, 'X-Api-Key')
  assert.equal(personalizada.token, null)

  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com', exportPath: 'export' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com', exportPath: '//otro' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com', statusPath: '/a?b' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com', authHeader: 'Bad Header' }).ok, false)
  assert.equal(validarConfigApi({ baseUrl: 'https://api.agencia.com', token: 'a\nb' }).ok, false)
  // Un host que empieza por "fc" pero es un dominio normal no se bloquea.
  assert.equal(validarConfigApi({ baseUrl: 'https://fcb-agencia.com' }).ok, true)
})

test('cabeceras API: Bearer solo si hay token, con la cabecera configurada', () => {
  const cfg = { baseUrl: 'https://api.agencia.com', exportPath: '/export', statusPath: '/status', authHeader: 'X-Key' }
  assert.deepEqual(cabecerasApi(cfg, null), { 'Content-Type': 'application/json', Accept: 'application/json' })
  assert.deepEqual(cabecerasApi(cfg, 'abc'), {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Key': 'Bearer abc',
  })
})

test('payloadExportacion y payloadEstado arman el contrato JSON', () => {
  const payload = payloadExportacion('Agencia X', [
    {
      idCaso: UUID_A,
      referencia: 'V-1',
      contacto: 'Ana',
      email: 'ana@ejemplo.com',
      telefono: '600111222',
      producto: 'Curso',
      deudaVencida: 100,
      deudaFutura: 20,
      moneda: 'EUR',
      vencimientoMasAntiguo: '2026-11-01',
      notas: 'nota',
    },
  ])
  assert.equal(payload.agencia, 'Agencia X')
  assert.equal(payload.casos.length, 1)
  assert.equal(payload.casos[0].id_caso, UUID_A)
  assert.equal(payload.casos[0].deuda_vencida, 100)

  assert.deepEqual(payloadEstado('Agencia X', [{ id: UUID_A, externalId: 'EXT-1' }]), {
    agencia: 'Agencia X',
    casos: [{ id_caso: UUID_A, external_id: 'EXT-1' }],
  })
})

test('respuesta de exportación: admite external_id sin estado y rechaza estados raros', () => {
  const { filas, error } = leerResultadosApi(
    {
      resultados: [
        { id_caso: UUID_A, external_id: 'EXT-1' },
        { id_caso: UUID_B, estado: 'en gestión', importe_recuperado: '25,5', nota: 'contactado' },
        { id_caso: UUID_B },
      ],
    },
    { exigirEstado: false }
  )
  assert.equal(error, null)
  assert.equal(filas.length, 3)
  assert.equal(filas[0].idExterno, 'EXT-1')
  assert.equal(filas[0].tieneEstado, false)
  assert.equal(filas[0].error, null)
  // La segunda y la tercera repiten id_caso: se invalidan las dos.
  assert.match(filas[1].error ?? '', /repetido/)
  assert.match(filas[2].error ?? '', /repetido/)
})

test('respuesta de estado: exige estado, valida importe/fecha y rechaza id ajeno', () => {
  const { filas, error } = leerResultadosApi(
    {
      resultados: [
        { id_caso: UUID_A, estado: 'cobrado', importe_recuperado: 120.5, fecha: '2026-12-01', nota: 'pagó' },
        { id_caso: UUID_B, estado: 'estado raro' },
        { id_caso: '33333333-3333-3333-3333-333333333333', estado: 'recuperado' },
        { external_id: 'EXT-9' },
        { id_caso: UUID_A, estado: 'recuperado', importe_recuperado: -1, fecha: '01/12/2026' },
      ],
    },
    { exigirEstado: true, idsPermitidos: [UUID_A, UUID_B] }
  )
  assert.equal(error, null)
  assert.equal(filas.length, 5)
  assert.equal(filas[1].error, 'Estado desconocido: «estado raro».')
  assert.equal(filas[2].error, 'El caso no pertenece a este envío.')
  assert.equal(filas[3].error, 'Falta el estado.')
  // La fila 1 y la 5 repiten UUID_A: ambas quedan invalidadas.
  assert.match(filas[0].error ?? '', /repetido/)
  assert.match(filas[4].error ?? '', /repetido/)
})

test('respuesta API: sin lista resultados o con demasiadas filas es error de formato', () => {
  assert.match(leerResultadosApi({}).error ?? '', /resultados/)
  assert.match(leerResultadosApi(null).error ?? '', /resultados/)
  assert.match(leerResultadosApi({ resultados: 'x' }).error ?? '', /resultados/)
  assert.match(leerResultadosApi({ resultados: new Array(5001).fill({}) }).error ?? '', /demasiadas/)
})

test('respuesta API: fila con error de la agencia no se aplica y conserva el motivo', () => {
  const { filas } = leerResultadosApi({
    resultados: [{ id_caso: UUID_A, external_id: 'EXT-1', error: 'Cliente duplicado' }],
  })
  assert.equal(filas.length, 1)
  assert.equal(filas[0].idCaso, UUID_A)
  assert.match(filas[0].error ?? '', /Cliente duplicado/)
})
