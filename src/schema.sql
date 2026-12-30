create table if not exists office (npi text primary key, name text not null);
create table if not exists fee (payer text not null, code text not null, cents int not null check (cents >= 0), primary key (payer, code));
-- Ordinary payment lines, from old files and from everything posted since. This is what the learner reads.
create table if not exists past (
  id int generated always as identity primary key, payer text not null, code text not null, billed int not null, units int not null,
  deductible int not null, allowed int not null, paid int not null, date date not null
);
create index if not exists past_payer on past (payer);
create table if not exists claim (
  control text primary key, last text not null, first text not null, visit date not null,
  charge int not null check (charge > 0), in_network boolean not null default true
);
create table if not exists claim_line (
  control text not null references claim, n int not null, code text not null, charge int not null, units int not null default 1,
  primary key (control, n)
);
create table if not exists deposit (trace text primary key, cents int not null, received date not null);
create table if not exists remit (
  id int generated always as identity primary key,
  payer text not null, trace text not null, total int not null, paid_on date, sha256 text not null,
  raw text not null, loaded_at timestamptz not null default now(),
  unique (payer, trace)
);
create table if not exists item (
  id int generated always as identity primary key,
  remit_id int not null references remit, seq int not null, control text not null, status text not null,
  patient text not null, visit date, payload jsonb not null, findings jsonb not null default '[]',
  paid int not null, write_off int not null, patient_owes int not null,
  state text not null default 'review' check (state in ('review', 'held', 'posted', 'follow-up')),
  unique (remit_id, seq)
);
-- The books. Rows are only ever added: a mistake is fixed with a new, opposite row.
create table if not exists ledger (
  id bigint generated always as identity primary key,
  item_id int not null references item, control text not null references claim,
  kind text not null check (kind in ('payment', 'write-off', 'patient-owes')),
  cents int not null, at timestamptz not null default now(),
  unique (item_id, kind)
);
create table if not exists audit (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  who text not null, what text not null, item_id int references item, remit_id int references remit, note text not null default ''
);
create or replace function add_only() returns trigger language plpgsql as $$ begin raise exception '% rows cannot be changed or deleted', tg_table_name; end $$;
create or replace trigger ledger_add_only before update or delete on ledger for each row execute function add_only();
create or replace trigger audit_add_only before update or delete on audit for each row execute function add_only();
