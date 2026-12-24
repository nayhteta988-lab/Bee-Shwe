drop trigger if exists marketplace_requires_approved_kyc on public.marketplace;
create trigger marketplace_requires_approved_kyc
before insert or update on public.marketplace
for each row execute function public.enforce_marketplace_approved_kyc();
