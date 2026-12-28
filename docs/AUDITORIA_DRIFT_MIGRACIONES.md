# Auditoría de deriva: 205 ficheros vs `schema_migrations`

Generado por `npm run auditar:drift` (`scripts/auditar-drift-migraciones.mjs`) contra el catálogo real.
Cada veredicto se apoya en objetos con nombre propio (tablas, columnas, índices, políticas, funciones, enums):
un fichero se da por aplicado solo si **todos** los objetos que crea existen y los que borra no.

Ficheros: **205** · filas registradas: **215** · sin fila: **2** · filas sin fichero: **16**

## Recuento por veredicto

| Veredicto | Ficheros |
| --- | ---: |
| ✅ aplicado-verificado | 2 |
| ✅ registrado | 203 |

## Los 149 ficheros

| Versión | Fichero | Veredicto | Objetos | Nota |
| --- | --- | --- | ---: | --- |
| `20260910090000` | `20260910090000_initial_growth_ops.sql` | ✅ registrado | 52/59 | contiene SQL dinámico |
| `20260910110000` | `20260910110000_restore_original_features.sql` | ✅ registrado | 385/391 | contiene SQL dinámico |
| `20260911100000` | `20260911100000_tracking_data_health.sql` | ✅ registrado | 19/19 | — |
| `20260911120000` | `20260911120000_fix_rls_p0.sql` | ✅ registrado | 2/2 | — |
| `20260911130000` | `20260911130000_fix_rls_p0_round2.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20260911140000` | `20260911140000_multi_tenant_foundation.sql` | ✅ registrado | 11/12 | contiene SQL dinámico |
| `20260911150000` | `20260911150000_multi_tenant_domain_tables.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20260911160000` | `20260911160000_fix_cron_unique_constraints.sql` | ✅ registrado | 4/4 | — |
| `20260911170000` | `20260911170000_tenant_scope_singleton_constraints.sql` | ✅ registrado | 0/0 | — |
| `20260911180000` | `20260911180000_finance_reconciliation.sql` | ✅ registrado | 6/6 | — |
| `20260911190000` | `20260911190000_drop_partners.sql` | ✅ registrado | 0/0 | — |
| `20260911200000` | `20260911200000_financial_integrity_constraints.sql` | ✅ registrado | 19/19 | — |
| `20260912100000` | `20260912100000_composite_perf_indexes.sql` | ✅ registrado | 3/4 | — |
| `20260912110000` | `20260912110000_tenant_branding.sql` | ✅ registrado | 0/0 | — |
| `20260912120000` | `20260912120000_carruseles_tenant_isolation.sql` | ✅ registrado | 15/15 | — |
| `20260912130000` | `20260912130000_amount_range_constraints.sql` | ✅ registrado | 0/0 | — |
| `20260912140000` | `20260912140000_tenant_scope_users_rls.sql` | ✅ registrado | 6/6 | contiene SQL dinámico |
| `20260912170000` | `20260912170000_stripe_customers.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20260912180000` | `20260912180000_contact_merge.sql` | ✅ registrado | 3/3 | contiene SQL dinámico |
| `20260912190000` | `20260912190000_fathom_meeting_id.sql` | ✅ registrado | 2/2 | — |
| `20260912200000` | `20260912200000_campaign_targets.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20260912210000` | `20260912210000_ai_agent.sql` | ✅ registrado | 12/12 | contiene SQL dinámico |
| `20260912220000` | `20260912220000_ai_memory_insights.sql` | ✅ registrado | 12/12 | — |
| `20260912230000` | `20260912230000_partners.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20260913090000` | `20260913090000_ai_usage_tracking.sql` | ✅ registrado | 2/2 | — |
| `20260913100000` | `20260913100000_storage_tenant_policies.sql` | ✅ registrado | 4/4 | — |
| `20260913110000` | `20260913110000_partners_profit_guard.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260913120000` | `20260913120000_partners_guard_revoke_rpc.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20260913130000` | `20260913130000_fathom_match_review.sql` | ✅ registrado | 6/6 | contiene SQL dinámico |
| `20260913140000` | `20260913140000_tenant_scoped_slug_uniques.sql` | ✅ registrado | 3/3 | — |
| `20260913150000` | `20260913150000_call_recordings.sql` | ✅ registrado | 11/11 | contiene SQL dinámico |
| `20260913160000` | `20260913160000_google_oauth_connections.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20260913170000` | `20260913170000_ga4_daily.sql` | ✅ registrado | 6/6 | contiene SQL dinámico |
| `20260913180000` | `20260913180000_email_invoices.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20260913190000` | `20260913190000_integration_sync_runs.sql` | ✅ registrado | 7/7 | — |
| `20260914090000` | `20260914090000_block_super_admin_self_grant.sql` | ✅ registrado | 1/1 | — |
| `20260914120000` | `20260914120000_tenant_scope_provider_uniques.sql` | ✅ registrado | 8/8 | — |
| `20260914130000` | `20260914130000_contacts_identity_uniques.sql` | ✅ registrado | 4/4 | — |
| `20260914150000` | `20260914150000_contacts_get_or_create.sql` | ✅ registrado | 0/1 | contacts_get_or_create la redefine contacts_lifecycle (20260921100000, registrada) con 12 argumentos; contiene SQL dinámico |
| `20260914160000` | `20260914160000_contacts_email_unique.sql` | ✅ registrado | 1/1 | — |
| `20260914170000` | `20260914170000_attribution_funnel_tenant_scope.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20260914180000` | `20260914180000_attribution_funnel_active_tenant.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20260914181000` | `20260914181000_retire_legacy_attribution_funnel.sql` | ✅ registrado | 0/0 | attribution_funnel() existe y no es ejecutable por roles de API (REVOKE aplicado) |
| `20260915100000` | `20260915100000_tracking_sites_and_raw_layer.sql` | ✅ registrado | 16/16 | — |
| `20260915110000` | `20260915110000_appointments_result_vocabulario.sql` | ✅ registrado | 1/1 | — |
| `20260915120000` | `20260915120000_growth_context.sql` | ✅ registrado | 4/4 | — |
| `20260915130000` | `20260915130000_rol_acotado_por_subcuenta.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260915140000` | `20260915140000_commission_invoices_lectura_acotada.sql` | ✅ registrado | 1/1 | — |
| `20260917100000` | `20260917100000_security_definer_execute_hardening.sql` | ✅ registrado | 0/0 | funciones de trigger sin EXECUTE para roles de API; contiene SQL dinámico |
| `20260918060000` | `20260918060000_add_is_monitoring.sql` | ✅ registrado | 1/1 | — |
| `20260918100000` | `20260918100000_tenant_archived_status.sql` | ✅ registrado | 0/0 | CHECK de tenants.status incluye 'archived' |
| `20260918120000` | `20260918120000_add_missing_fk_indexes.sql` | ✅ registrado | 95/95 | — |
| `20260918140000` | `20260918140000_meta_ads_funnel_dashboard.sql` | ✅ registrado | 11/11 | contiene SQL dinámico |
| `20260918150000` | `20260918150000_collaborators_core.sql` | ✅ registrado | 18/18 | contiene SQL dinámico |
| `20260918160000` | `20260918160000_fix_appointments_rls_recursion.sql` | ✅ registrado | 1/1 | — |
| `20260918170000` | `20260918170000_stripe_payments_mirror.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20260918180000` | `20260918180000_offer_audit_fields.sql` | ✅ registrado | 2/2 | — |
| `20260919100000` | `20260919100000_commission_base_net_of_gateway_fee.sql` | ✅ registrado | 2/2 | commission_base_for_collection(public.collections) existe en el catálogo; contiene SQL dinámico |
| `20260919110000` | `20260919110000_rls_tenant_isolation_remediation.sql` | ✅ registrado | 38/38 | contiene SQL dinámico |
| `20260919173000` | `20260919173000_campaign_funnel_assignments.sql` | ✅ registrado | 6/7 | idx_cfa_campaign lo elimina 20261006090000 (registrada) y lo sustituye campaign_funnel_assignments_campaign_idx |
| `20260919200000` | `20260919200000_knowledge_rag.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20260919210000` | `20260919210000_email_templates.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20260919220000` | `20260919220000_email_module.sql` | ✅ registrado | 17/17 | contiene SQL dinámico |
| `20260919230000` | `20260919230000_social_research.sql` | ✅ registrado | 14/14 | contiene SQL dinámico |
| `20260919231000` | `20260919231000_knowledge_embeddings.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260920073903` | `20260920073903_f1_security_revoke_anon_match_knowledge_and_backup_rls.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20260920074321` | `20260920074321_f1_knowledge_chunks_tenant_membership_gate.sql` | ✅ registrado | 2/2 | — |
| `20260920120000` | `20260920120000_knowledge_types_filter.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260921100000` | `20260921100000_contacts_lifecycle.sql` | ✅ registrado | 2/2 | — |
| `20260921110000` | `20260921110000_f6_fathom_match_review_contact_id.sql` | ✅ registrado | 2/2 | — |
| `20260921172046` | `20260921172046_s0_4_match_knowledge_chunks_gate_subcuenta.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20260921190000` | `20260921190000_collaborator_profile_invariant.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260921194500` | `20260921194500_collaborator_ghl_backfill.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20260921200000` | `20260921200000_contact_custom_fields.sql` | ✅ registrado | 8/8 | contiene SQL dinámico |
| `20260921230000` | `20260921230000_collaborator_cutoff_ghl_custom_ref.sql` | ✅ registrado | 1/1 | — |
| `20260921233000` | `20260921233000_collaborator_solo_agendaron.sql` | ✅ registrado | 1/1 | — |
| `20260922080000` | `20260922080000_vsl_soft_delete.sql` | ✅ registrado | 3/3 | — |
| `20260922100000` | `20260922100000_invoice_ai_identity_traceability.sql` | ✅ registrado | 11/11 | — |
| `20260922130000` | `20260922130000_revoke_custom_field_cleanup_execute.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20260923090000` | `20260923090000_event_types.sql` | ✅ registrado | 2/2 | — |
| `20260923100000` | `20260923100000_contacts_lead_channel_normalize.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20260923120000` | `20260923120000_contacts_get_or_create_lead_channel.sql` | ✅ registrado | 0/1 | contiene SQL dinámico |
| `20260923160000` | `20260923160000_users_pays_commissions.sql` | ✅ registrado | 1/1 | — |
| `20260923193000` | `20260923193000_raw_events_unique_total_para_upsert.sql` | ✅ registrado | 1/1 | — |
| `20260924222339` | `20260924222339_annotations.sql` | ✅ registrado | 7/7 | — |
| `20260925053900` | `20260925053900_growth_context_coste_entrega.sql` | ✅ registrado | 1/1 | — |
| `20260925064433` | `20260925064433_users_pays_commissions_repo_sync.sql` | ✅ registrado | 1/1 | — |
| `20260925085324` | `20260925085324_partners_user_id.sql` | ✅ registrado | 2/2 | — |
| `20260928191947` | `20260928191947_resolve_payment_inbox.sql` | ✅ registrado | 0/1 | contiene SQL dinámico |
| `20260929061431` | `20260929061431_stripe_price_map.sql` | ✅ registrado | 4/4 | — |
| `20261001162712` | `20261001162712_revoke_collaborator_ghl_backfill_execute.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261003082207` | `20261003082207_gate_team_scope_to_leadership.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261003122304` | `20261003122304_scope_stripe_payments_to_attribution.sql` | ✅ registrado | 0/0 | — |
| `20261003123000` | `20261003123000_audit_logs_entity_created_idx.sql` | ✅ registrado | 1/1 | — |
| `20261003135010` | `20261003135010_reservation_stripe_refunds.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20261003190000` | `20261003190000_appointments_ghl_calendar_id.sql` | ✅ registrado | 2/2 | — |
| `20261004100000` | `20261004100000_scope_stripe_customers_to_contact_visibility.sql` | ✅ registrado | 0/0 | — |
| `20261004100100` | `20261004100100_aislamiento_entre_subcuentas_stripe_payments_y_knowledge_chunks.sql` | ✅ registrado | 2/2 | — |
| `20261004163301` | `20261004163301_stripe_payments_refunded_at.sql` | ✅ registrado | 2/2 | — |
| `20261004172134` | `20261004172134_stripe_payments_fx.sql` | ✅ registrado | 1/1 | — |
| `20261005134300` | `20261005134300_endurecimiento_funciones.sql` | ✅ registrado | 0/0 | guard_reservation_refund sin EXECUTE y search_path fijado en las dos normalizadoras; contiene SQL dinámico |
| `20261006090000` | `20261006090000_optimize_rls_and_foreign_key_indexes.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261006150000` | `20261006150000_adjust_sale_collaborator_commission.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261007120000` | `20261007120000_event_types_hotmart_whop.sql` | ✅ registrado | 0/0 | — |
| `20261008122259` | `20261008122259_google_calendar_per_closer_read_only.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261008130000` | `20261008130000_google_calendar_event_ingestion.sql` | ✅ registrado | 6/6 | contiene SQL dinámico |
| `20261008143000` | `20261008143000_google_calendar_reconciliation.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20261009010000` | `20261009010000_vsl_tracking_foundation.sql` | ✅ registrado | 16/16 | contiene SQL dinámico |
| `20261009110000` | `20261009110000_vsl_tracking_access.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261009120000` | `20261009120000_vsl_tracking_fk_indexes.sql` | ✅ registrado | 4/4 | — |
| `20261009160000` | `20261009160000_mcp_server_oauth_and_reader.sql` | ✅ registrado | 11/11 | contiene SQL dinámico |
| `20261009170000` | `20261009170000_appointment_attribution_evidence.sql` | ✅ registrado | 1/1 | — |
| `20261009200000` | `20261009200000_link_sales_to_unambiguous_appointments.sql` | ✅ registrado | 0/0 | data repair aplicado el 29-nov con autorización del dueño: 9 ventas enlazadas (1 tenant, 7 filas de comisión con base afectada); la sonda confirma 0 pendientes — la sonda NO lo confirma |
| `20261010100000` | `20261010100000_advisor_cleanup.sql` | ✅ registrado | 1/2 | — |
| `20261010140000` | `20261010140000_mcp_reader_grants_sync_catalog.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261012074534` | `20261012074534_instagram_intelligence.sql` | ✅ registrado | 6/6 | — |
| `20261012081500` | `20261012081500_instagram_intelligence_post_fk_index.sql` | ✅ registrado | 1/1 | — |
| `20261013143000` | `20261013143000_google_oauth_centralized.sql` | ✅ registrado | 2/2 | — |
| `20261013210039` | `20261013210039_integration_settings_key_fingerprint.sql` | ✅ registrado | 1/1 | — |
| `20261013214851` | `20261013214851_block_manual_collaborator_reattribution.sql` | ✅ registrado | 3/3 | contiene SQL dinámico |
| `20261014120000` | `20261014120000_platform_settings.sql` | ✅ registrado | 1/1 | — |
| `20261014160000` | `20261014160000_user_fathom_connections.sql` | ✅ registrado | 4/4 | — |
| `20261016100000` | `20261016100000_tasks_select_colaboradora.sql` | ✅ registrado | 1/1 | — |
| `20261018100000` | `20261018100000_appointments_heredar_cualificacion.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261019200000` | `20261019200000_restore_team_scheduling_scope_appointments.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261020100000` | `20261020100000_forms_module.sql` | ✅ registrado | 36/37 | forms_write_roles se dividió en insert/update/delete en 20261020130000_forms_hardening (registrada como 20261029151952); contiene SQL dinámico |
| `20261020120000` | `20261020120000_forms_csm_solo_alumnos.sql` | ✅ registrado | 4/4 | — |
| `20261020130000` | `20261020130000_forms_hardening.sql` | ✅ registrado | 3/3 | — |
| `20261021100000` | `20261021100000_contacts_scheduling_scope_solo_con_cita.sql` | ✅ registrado | 0/0 | contacts_select_scope conserva el alcance de agenda solo con cita |
| `20261022100000` | `20261022100000_conversaciones.sql` | ✅ registrado | 13/13 | — |
| `20261023100000` | `20261023100000_lanzamientos.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20261024120000` | `20261024120000_public_tenant_branding_whitelist.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261027100000` | `20261027100000_mcp_reader_conversaciones.sql` | ✅ registrado | 0/0 | mcp_reader puede SELECT en conversations (GRANT aplicado) |
| `20261027120000` | `20261027120000_pgss_baseline_snapshots.sql` | ✅ registrado | 3/3 | contiene SQL dinámico |
| `20261030100000` | `20261030100000_conversaciones_notas.sql` | ✅ registrado | 4/4 | — |
| `20261031120000` | `20261031120000_launch_content.sql` | ✅ registrado | 3/3 | — |
| `20261031130000` | `20261031130000_launch_checklist.sql` | ✅ registrado | 3/3 | — |
| `20261101100000` | `20261101100000_launch_reports.sql` | ✅ registrado | 3/3 | — |
| `20261101110000` | `20261101110000_launch_guion.sql` | ✅ registrado | 1/1 | — |
| `20261102120000` | `20261102120000_refunds_created_by_nullable.sql` | ✅ registrado | 0/0 | refunds.created_by admite NULL |
| `20261103130000` | `20261103130000_facturas_storage_por_carpeta.sql` | ✅ registrado | 4/4 | — |
| `20261103140000` | `20261103140000_colaborador_privacidad_users_perfiles.sql` | ✅ registrado | 2/2 | — |
| `20261110100000` | `20261110100000_lanzamientos_cierre.sql` | ✅ registrado | 1/1 | — |
| `20261110110000` | `20261110110000_cold_calling.sql` | ✅ registrado | 15/15 | contiene SQL dinámico |
| `20261116120000` | `20261116120000_formacion_colaboradoras.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261117100000` | `20261117100000_formacion_sops.sql` | ✅ registrado | 3/3 | — |
| `20261118100000` | `20261118100000_aislamiento_tenant_cierre.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261119100000` | `20261119100000_google_oauth_tokens_solo_servidor.sql` | ✅ registrado | 0/0 | anon sin acceso y refresh_token no legible por authenticated |
| `20261121100000` | `20261121100000_formacion_pantallas.sql` | ✅ registrado | 1/1 | — |
| `20261129120000` | `20261129120000_cold_calling_indices_fk.sql` | ✅ registrado | 6/6 | — |
| `20261129134000` | `20261129134000_revoke_anon_write_grants.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261207120000` | `20261207120000_student_journey.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20261207120100` | `20261207120100_student_journey_indices_fk.sql` | ✅ registrado | 1/1 | — |
| `20261208120000` | `20261208120000_student_journey_inicio_llamada.sql` | ✅ registrado | 0/0 | — |
| `20261208140000` | `20261208140000_student_journey_paso_inicial_trigger.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261208160000` | `20261208160000_student_journey_incidencias.sql` | ✅ registrado | 0/0 | — |
| `20261208160100` | `20261208160100_student_journey_paso_inicial_onboarding.sql` | ✅ registrado | 1/1 | — |
| `20261208180000` | `20261208180000_student_journey_impagos_automatico.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261209120000` | `20261209120000_csm_ve_alumnos.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20261215100000` | `20261215100000_mcp_reader_membresia_y_conversaciones.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261215110000` | `20261215110000_mcp_writer_y_auditoria.sql` | ✅ registrado | 3/3 | contiene SQL dinámico |
| `20261215120000` | `20261215120000_mcp_roles_heredan_authenticated.sql` | ✅ registrado | 0/0 | — |
| `20261216100000` | `20261216100000_conversaciones_guion_versiones.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20261218100000` | `20261218100000_conversaciones_analisis.sql` | ✅ registrado | 5/5 | — |
| `20261218120000` | `20261218120000_conversaciones_automatizaciones.sql` | ✅ registrado | 19/20 | contiene SQL dinámico |
| `20261220100000` | `20261220100000_conversation_messages_remitente_ghl.sql` | ✅ registrado | 1/1 | — |
| `20261220140000` | `20261220140000_user_private.sql` | ✅ registrado | 4/4 | — |
| `20261220160000` | `20261220160000_meta_diccionario_entidades.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20261221010000` | `20261221010000_conversion_envios.sql` | ✅ aplicado-verificado | 3/3 | — |
| `20261221030000` | `20261221030000_audiencia_miembros.sql` | ✅ aplicado-verificado | 3/3 | — |
| `20261221120000` | `20261221120000_recobros.sql` | ✅ registrado | 30/30 | contiene SQL dinámico |
| `20261221130000` | `20261221130000_recobros_api.sql` | ✅ registrado | 2/2 | — |
| `20261221140000` | `20261221140000_recobros_cobro_acceso.sql` | ✅ registrado | 3/3 | — |
| `20261222100000` | `20261222100000_colaboraciones_busqueda.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261222110000` | `20261222110000_colaboraciones_pipeline.sql` | ✅ registrado | 5/5 | contiene SQL dinámico |
| `20261222120000` | `20261222120000_cold_calling_evidencias.sql` | ✅ registrado | 11/14 | contiene SQL dinámico |
| `20261222130000` | `20261222130000_cold_calling_evidencias_endurecimiento.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261222140000` | `20261222140000_cold_calling_reagenda.sql` | ✅ registrado | 3/4 | contiene SQL dinámico |
| `20261222150000` | `20261222150000_cold_calling_atribucion_venta.sql` | ✅ registrado | 4/4 | contiene SQL dinámico |
| `20261222160000` | `20261222160000_cold_calling_facturacion.sql` | ✅ registrado | 6/6 | contiene SQL dinámico |
| `20261222170000` | `20261222170000_cold_calling_facturacion_gasto_nomina.sql` | ✅ registrado | 1/1 | — |
| `20261222180000` | `20261222180000_student_formations_hub.sql` | ✅ registrado | 8/8 | contiene SQL dinámico |
| `20261222200000` | `20261222200000_student_success_p2.sql` | ✅ registrado | 9/9 | contiene SQL dinámico |
| `20261222210000` | `20261222210000_student_quality_p3.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20261222220000` | `20261222220000_student_gamification_p4.sql` | ✅ registrado | 14/14 | contiene SQL dinámico |
| `20261222230000` | `20261222230000_student_reviews_p5.sql` | ✅ registrado | 18/18 | contiene SQL dinámico |
| `20261222233000` | `20261222233000_student_reviews_p5_una_solicitud.sql` | ✅ registrado | 1/1 | contiene SQL dinámico |
| `20261222234500` | `20261222234500_student_kpis_p6.sql` | ✅ registrado | 2/2 | contiene SQL dinámico |
| `20261223000000` | `20261223000000_colaboraciones_apify_cuentas.sql` | ✅ registrado | 6/6 | — |
| `20261223010000` | `20261223010000_student_journey_triggers_revoke_execute.sql` | ✅ registrado | 0/0 | contiene SQL dinámico |
| `20261224100000` | `20261224100000_manager_crea_su_trabajo.sql` | ✅ registrado | 9/9 | — |
| `20261224101000` | `20261224101000_csm_sin_contratos_de_equipo.sql` | ✅ registrado | 4/4 | — |
| `20261224160000` | `20261224160000_content_items_video_y_cortes.sql` | ✅ registrado | 1/1 | — |
| `20261224170000` | `20261224170000_appointments_followup_at.sql` | ✅ registrado | 2/2 | — |
| `20261225120000` | `20261225120000_conexiones_app.sql` | ✅ registrado | 4/4 | — |
| `20261225200000` | `20261225200000_publicaciones_contenido.sql` | ✅ registrado | 7/7 | — |
| `20261225210000` | `20261225210000_notas_de_cobro_quien_anota.sql` | ✅ registrado | 1/1 | — |
| `20261226120000` | `20261226120000_sync_runs_omitida.sql` | ✅ registrado | 0/0 | — |
| `20261227120000` | `20261227120000_student_plataformas_origen 2.sql` | ✅ registrado | 0/0 | — |
| `20261227120000` | `20261227120000_student_plataformas_origen 3.sql` | ✅ registrado | 0/0 | — |
| `20261227120000` | `20261227120000_student_plataformas_origen 4.sql` | ✅ registrado | 0/0 | — |
| `20261227120000` | `20261227120000_student_plataformas_origen.sql` | ✅ registrado | 0/0 | — |
| `20261227130000` | `20261227130000_student_access_outbox 2.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20261227130000` | `20261227130000_student_access_outbox.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |
| `20261227140000` | `20261227140000_student_auto_touches.sql` | ✅ registrado | 7/7 | contiene SQL dinámico |

## Filas de `schema_migrations` sin fichero

| Versión | Nombre | Veredicto | `statements` | Detalle |
| --- | --- | --- | --- | --- |
| `20260914143947` | contacts_get_or_create_revoke_authenticated | ✅ efecto vivo | sí | EXECUTE de contacts_get_or_create revocado a authenticated |
| `20260914190440` | tracking_sites_and_raw_layer | ✅ efecto vivo | sí | 16/16 objetos del SQL guardado siguen vivos |
| `20260914194035` | appointments_result_vocabulario_y_marcado | ✅ efecto vivo | sí | 1/1 objetos del SQL guardado siguen vivos |
| `20260923072859` | event_types | ✅ efecto vivo | sí | 2/2 objetos del SQL guardado siguen vivos |
| `20261008214524` | career_schema_v1 | 🗑️ histórica eliminada | sí | creó el esquema career (34 objetos) y 20261015175334 lo eliminó al quedar vacío: 0 objetos vivos es el estado correcto |
| `20261012232040` | career_rls_deny_by_default_v1 | 🗑️ histórica eliminada | sí | RLS del esquema career: el esquema entero lo eliminó 20261015175334 |
| `20261015175334` | drop_empty_career_schema | ✅ efecto vivo | sí | el esquema career ya no existe (drop aplicado) |
| `20261019193051` | restore_team_scheduling_scope_appointments | ✅ efecto vivo | sí | 1/1 objetos del SQL guardado siguen vivos |
| `20261019193321` | restore_team_scheduling_scope_contacts | ✅ efecto vivo | sí | contacts_select_scope conserva el alcance equipo |
| `20261022103652` | conversaciones_solo_lectura | ✅ efecto vivo | sí | anon y authenticated sin INSERT/UPDATE en conversations |
| `20261029151952` | 20261020130000_forms_hardening | ✅ efecto vivo | sí | 3/3 objetos del SQL guardado siguen vivos |
| `20261103124144` | facturas_storage_por_carpeta | ✅ efecto vivo | sí | 4/4 objetos del SQL guardado siguen vivos |
| `20261103130720` | colaborador_privacidad_users_perfiles | ✅ efecto vivo | sí | 2/2 objetos del SQL guardado siguen vivos |
| `20261221000636` | conversion_envios | ⚠️ efecto parcial | sí | 3/4 objetos del SQL guardado siguen vivos |
| `20261221000708` | conversion_envios_quitar_indice_redundante | ❓ sin objetos | sí | sin fichero homónimo ni objetos que comprobar |
| `20261221003828` | audiencia_miembros | ↔️ renombrada | sí | mismo SQL que `20261221030000_audiencia_miembros.sql`: la fila se renumeró a `20261221030000` |

Huérfanas renumerables (mismo SQL): **1** · efecto vivo: **11** · histórica eliminada: **2** · parcial: **1** · sin objetos: **1**

_Medido: 2026-12-28T09:25:16.362Z · 467 tablas/vistas, 510 políticas, 348 funciones en el catálogo._
