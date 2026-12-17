-- MCP: las políticas RLS de la app son `TO authenticated`; mcp_reader/mcp_writer NO eran authenticated, así que el RLS
-- no les aplicaba ninguna política y TODO devolvía 0 filas (list_tenants = []) o `permission denied for function
-- is_student_staff / is_team_scheduling_scope_allowed`. Con INHERIT heredan los privilegios y las políticas de
-- `authenticated`: ven exactamente lo que vería la sesión web del usuario (claims inyectadas).
-- Lectura: transacción READ ONLY. Escritura: el dinero se excluye en el ejecutor (lib/mcp/sql-executor.ts) además de por RLS.
-- Ya aplicada en producción para mcp_reader el 15-dic-2026; el writer se aplica con este PR. Idempotente.
GRANT authenticated TO mcp_reader WITH INHERIT TRUE, SET FALSE;
GRANT authenticated TO mcp_writer WITH INHERIT TRUE, SET FALSE;
