-- Rewrite existing broad Owner/Admin policies so Admin access is category-grant based.
do $$
declare p record; v_category text; v_using text; v_check text; v_sql text;
begin
 for p in select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
 where schemaname in ('public','storage')
 and (coalesce(qual,'') like '%r.role = ANY (ARRAY[''owner''::text, ''admin''::text])%'
   or coalesce(with_check,'') like '%r.role = ANY (ARRAY[''owner''::text, ''admin''::text])%')
 loop
  v_category:=case
   when p.tablename='announcements' then 'announcements'
   when p.tablename='apiaries' then 'apiaries'
   when p.tablename in ('app_settings','app_state') then 'settings'
   when p.tablename in ('articles','flowers') then 'content'
   when p.tablename='audit_logs' then 'audit_logs'
   when p.tablename in ('community_posts','community_comments','community_reactions') then 'community'
   when p.tablename='hive_inspections' then 'hive_inspections'
   when p.tablename='honey_harvests' then 'honey_harvests'
   when p.tablename='honey_prices' then 'honey_prices'
   when p.tablename='marketplace' then 'marketplace'
   when p.tablename='reports' then 'reports'
   when p.tablename in ('support_tickets','support_messages') then 'support'
   when p.tablename='videos' or (p.schemaname='storage' and p.tablename='objects') then 'media'
   else null end;
  if v_category is null then continue; end if;
  v_using:=p.qual; v_check:=p.with_check;
  if v_using is not null then v_using:=replace(v_using,'r.role = ANY (ARRAY[''owner''::text, ''admin''::text])','(r.role = ''owner''::text OR (r.role = ''admin''::text AND private.has_admin_permission('''||v_category||''')))'); end if;
  if v_check is not null then v_check:=replace(v_check,'r.role = ANY (ARRAY[''owner''::text, ''admin''::text])','(r.role = ''owner''::text OR (r.role = ''admin''::text AND private.has_admin_permission('''||v_category||''')))'); end if;
  execute format('drop policy %I on %I.%I',p.policyname,p.schemaname,p.tablename);
  v_sql:=format('create policy %I on %I.%I as %s for %s to %s',p.policyname,p.schemaname,p.tablename,p.permissive,p.cmd,array_to_string(p.roles,', '));
  if v_using is not null then v_sql:=v_sql||format(' using (%s)',v_using); end if;
  if v_check is not null then v_sql:=v_sql||format(' with check (%s)',v_check); end if;
  execute v_sql;
 end loop;
end $$;
