create unique index if not exists payment_transactions_provider_reference_ci_uidx
on public.payment_transactions (lower(provider), lower(provider_transaction_id))
where provider_transaction_id is not null and btrim(provider_transaction_id) <> '';
