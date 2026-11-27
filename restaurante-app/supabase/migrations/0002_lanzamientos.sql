-- ============================================================
--  0002_lanzamientos.sql — versiones publicadas de la app
--
--  Cada fila es un binario listo para instalar (`.apk`, `.exe`) o un
--  bundle OTA (`.zip`) que la tablet puede bajarse.
--
--  La app consulta SIEMPRE con la clave `anon` y solo lee: la fila más
--  nueva de su plataforma y canal. Publicar es cosa del backend
--  (`service_role`), que sube el archivo al bucket y hace el insert.
--
--  Ejecutar DESPUÉS de 0001_pos.sql.
-- ============================================================
create table if not exists public.app_lanzamientos (
  id               uuid primary key default gen_random_uuid(),
  plataforma       text not null check (plataforma in ('android', 'windows', 'web', 'ios')),
  canal            text not null default 'stable' check (canal in ('stable', 'beta')),
  version          text not null check (version ~ '^\d+\.\d+\.\d+$'),
  -- Entero que SIEMPRE sube (1.0.24 → 10024). Manda sobre `version`
  -- porque dos builds del mismo número se ordenan igual por versión.
  build            integer not null check (build > 0),
  tipo             text not null default 'apk' check (tipo in ('ota', 'apk', 'exe')),
  url              text not null check (url ~ '^https://'),
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  tamano_bytes     bigint check (tamano_bytes is null or tamano_bytes > 0),
  notas            text,
  -- Obligatoria: la app no deja seguir sin instalar (cambio de esquema,
  -- corrección de dinero). El aviso normal es discreto.
  obligatoria      boolean not null default false,
  -- Build mínimo que puede seguir usando la app sin actualizar.
  minimo_soportado integer not null default 0,
  publicado_en     timestamptz not null default now(),
  unique (plataforma, canal, build)
);

-- La consulta de arranque es exactamente esta: última build del canal.
create index if not exists idx_lanzamientos_ultimo
  on public.app_lanzamientos (plataforma, canal, build desc);

alter table public.app_lanzamientos enable row level security;

drop policy if exists "lanzamientos legibles" on public.app_lanzamientos;
create policy "lanzamientos legibles" on public.app_lanzamientos
  for select to anon, authenticated using (true);
-- Sin políticas de INSERT/UPDATE/DELETE: publica el backend.

-- ─── Bucket de binarios ─────────────────────────────────────
-- Público: la tablet descarga sin firmar URLs. Eso no expone datos del
-- restaurante, solo los instaladores.
insert into storage.buckets (id, name, public)
values ('lanzamientos', 'lanzamientos', true)
on conflict (id) do update set public = true;

drop policy if exists "descarga publica de lanzamientos" on storage.objects;
create policy "descarga publica de lanzamientos" on storage.objects
  for select to anon, authenticated using (bucket_id = 'lanzamientos');

-- ─── Cómo se publica una versión ────────────────────────────
-- 1. Subir el binario (service_role) a:
--      lanzamientos/android/ibiza-1.0.24.apk
-- 2. Calcular el SHA-256 en hex minúsculas (64 caracteres):
--      sha256sum ibiza-1.0.24.apk
-- 3. Insertar la fila:
--
--    insert into public.app_lanzamientos
--      (plataforma, canal, version, build, tipo, url, sha256, tamano_bytes, notas)
--    values
--      ('android', 'stable', '1.0.24', 10024, 'apk',
--       'https://<proyecto>.supabase.co/storage/v1/object/public/lanzamientos/android/ibiza-1.0.24.apk',
--       '<sha256 de 64 caracteres>', 18432123,
--       'Corrige el arranque con caché vacía');
--
-- La app compara `build` contra el suyo (APP_VERSION 1.0.23 → 10023):
-- 10024 > 10023 → hay actualización. Si la fila no existe, no hay nada
-- que hacer y el chequeo termina en silencio.
