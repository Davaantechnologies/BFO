-- The legacy BFO token-session table is unavailable to the runtime role.
-- Keep it RLS-enabled and explicitly deny every operation while Auth cutover proceeds.
DROP POLICY IF EXISTS bfo_sessions_deny_all ON public.sessions;
CREATE POLICY bfo_sessions_deny_all ON public.sessions
  FOR ALL TO bfo_app USING (false) WITH CHECK (false);
