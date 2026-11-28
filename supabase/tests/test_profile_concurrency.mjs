// Disposable loopback only. Requires PostgreSQL already running and migrations applied.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe';
const connection = 'host=127.0.0.1 port=56485 dbname=portfolio_05r_test user=portfolio_test connect_timeout=10';
const args = ['-X', '-w', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
const parent = '00000000-0000-0000-0000-000000000021';
const owner = '00000000-0000-0000-0000-000000000011';
const auth = '00000000-0000-0000-0000-000000000001';
const payload = JSON.stringify({shared:{name:'Synthetic'},en:{headline:'Example',intro:'Hello'},id:{headline:'Contoh',intro:'Halo'}});
const quote = value => value == null ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'";
const digest = "decode(repeat('ab',32),'hex')";
const becomeCaller = 'SET SESSION AUTHORIZATION cms_operation_login;';
const resetCaller = 'RESET SESSION AUTHORIZATION;';

function run(sql) {
    const result = spawnSync(psql, [...args, '-d', connection], { input: sql, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(result.error ?? result.stderr);
    return result.stdout.trim();
}

function launch(sql, name, onReady) {
    return new Promise((resolve, reject) => {
        const child = spawn(psql, [...args, '-d', connection + ' application_name=' + name], {windowsHide:true});
        let output = '';
        let error = '';
        let ready = false;
        child.stdout.setEncoding('utf8').on('data', text => {
            output += text;
            if (!ready && output.includes('lock-ready')) {
                ready = true;
                onReady?.();
            }
        });
        child.stderr.setEncoding('utf8').on('data', text => { error += text; });
        child.on('error', reject);
        child.stdin.on('error', () => { /* psql may exit early after an expected SQL error */ });
        child.on('close', code => resolve({code,output,error}));
        child.stdin.end(sql);
    });
}

async function race(label, first, second, expectedState) {
    const suffix = randomUUID().replaceAll('-', '').slice(0,12);
    const secondName = 'portfolio_wait_' + suffix;
    let contender;
    const leaderSql = `SET statement_timeout='12s';
BEGIN;
${first}
SELECT 'lock-ready';
DO $wait$
DECLARE deadline timestamptz := clock_timestamp()+interval '8 seconds';
BEGIN
  LOOP
    PERFORM pg_stat_clear_snapshot();
    EXIT WHEN EXISTS (SELECT FROM pg_stat_activity WHERE application_name=${quote(secondName)}
        AND wait_event_type='Lock');
    IF clock_timestamp() >= deadline THEN RAISE EXCEPTION 'Contender never waited on a lock'; END IF;
    PERFORM pg_sleep(0.05);
  END LOOP;
END $wait$;
COMMIT;`;
    const leader = await launch(leaderSql,'portfolio_lead_'+suffix, () => {
        contender = launch("SET statement_timeout='12s';\n" + second, secondName);
    });
    assert.equal(leader.code,0,leader.error);
    assert.ok(contender,'The second PostgreSQL connection was not started');
    const outcome = await contender;
    if (expectedState) {
        assert.notEqual(outcome.code,0,label);
        assert.match(outcome.error,new RegExp('\\b' + expectedState + '\\b'),label);
    } else {
        assert.equal(outcome.code,0,outcome.error);
    }
    console.log('PASS concurrent ' + label);
    return {leader,outcome};
}

function request(action, target, revision, edit, lock, data) {
    const operation = randomUUID();
    const sensitive = ['publish','archive','unpublish'].includes(action);
    const proof = sensitive ? randomUUID() : null;
    const values = [action,target,revision,edit,lock,data ? 1 : null,data].map(quote);
    const fp = `api.profile_fingerprint(${values.join(',')})`;
    if (sensitive) {
        run(`INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,
            proof_parent_id,proof_action,proof_target,proof_operation,proof_fingerprint,proof_verified_at)
            VALUES(${quote(proof)},${quote(owner)},'step_up',sha256(uuid_send(${quote(proof)}::uuid)),0,
                now()+interval '4 minutes',${quote(parent)},${quote(action)},${quote(target)},${quote(operation)},${fp},now());`);
    }
    const issued = quote(ticketTime);
    const sql = `SELECT api.profile_mutate(${quote(action)},${quote(parent)},${digest},${quote(proof)},
        ${quote(operation)},${fp},${issued},${issued}::timestamptz+interval '4 minutes',
        ${quote(randomUUID())},${values.slice(1).join(',')});`;
    return {operation, sql: becomeCaller + sql + resetCaller};
}

const setup = run(`DO $guard$ BEGIN
    IF current_database() <> 'portfolio_05r_test' OR session_user <> 'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR EXISTS (SELECT FROM auth.users) THEN
        RAISE EXCEPTION 'Expected a fresh isolated fixture';
    END IF;
END $guard$;
INSERT INTO auth.users(id) VALUES (${quote(auth)});
INSERT INTO private.admin_account(id,auth_user_id,username_norm)
VALUES(${quote(owner)},${quote(auth)},'fixture');
DO $locator$ BEGIN
    IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema='private'
        AND table_name='admin_account' AND column_name='locator_envelope') THEN
        UPDATE private.admin_account SET locator_envelope=decode('01'||repeat('00',32),'hex'),locator_key_id='fixture';
    END IF;
END $locator$;
UPDATE private.admin_account SET enabled=true,disabled_at=NULL;
INSERT INTO private.admin_session(id,owner_id,kind,cookie_digest,owner_epoch,expires_at,idle_until,aal,encrypted_tokens,key_id)
VALUES(${quote(parent)},${quote(owner)},'session',${digest},0,now()+interval '1 hour',now()+interval '30 minutes',2,decode('00','hex'),'fixture');
SELECT created_at FROM private.admin_session WHERE id=${quote(parent)};`);
const ticketTime = setup.split(/\r?\n/).at(-1);
const create = request('create',null,null,null,null,payload);
const decodeResult = output => JSON.parse(output.split(/\r?\n/).find(line => line.startsWith('{')));
let state = decodeResult(run(create.sql));
const entity = state.entityId;
let revision = state.draftRevisionId;
let publish = request('publish',entity,revision,0,0,null);
const same = await race('same proof and ticket',publish.sql,publish.sql,null);
assert.deepEqual(decodeResult(same.leader.output),decodeResult(same.outcome.output));
assert.equal(run(`SELECT count(*) FROM private.audit_event WHERE operation_id=${quote(publish.operation)};`),'1');

let start = request('start',entity,null,null,1,null);
state = decodeResult((await race('revision allocation',start.sql,request('start',entity,null,null,1,null).sql,'P0001')).leader.output);
revision = state.draftRevisionId;
let edit = request('edit',entity,revision,0,2,payload);
await race('draft edits',edit.sql,request('edit',entity,revision,0,2,payload).sql,'P0001');

publish = request('publish',entity,revision,1,3,null);
await race('different publish requests',publish.sql,request('publish',entity,revision,1,3,null).sql,'P0001');
state = decodeResult(run(request('start',entity,null,null,4,null).sql));
revision = state.draftRevisionId;
publish = request('publish',entity,revision,0,5,null);
await race('publish versus archive',publish.sql,request('archive',entity,null,null,5,null).sql,'P0001');

state = decodeResult(run(request('start',entity,null,null,6,null).sql));
revision = state.draftRevisionId;
publish = request('publish',entity,revision,0,7,null);
const withdrawal = request('unpublish',entity,null,null,8,null);
await race('publish then unpublish, generation serialized',publish.sql,withdrawal.sql,null);
assert.equal(run('SELECT generation FROM private.publication_control WHERE id;'),'5');

state = decodeResult(run(request('restore_revision',entity,revision,null,9,null).sql));
revision = state.draftRevisionId;
publish = request('publish',entity,revision,0,10,null);
edit = request('edit',entity,revision,0,10,payload);
await race('draft edit versus publish',edit.sql,publish.sql,'P0001');

publish = request('publish',entity,revision,1,11,null);
const revoke = `SELECT id FROM private.admin_account WHERE id=${quote(owner)} FOR UPDATE;
    UPDATE private.admin_session SET revoked_at=clock_timestamp() WHERE id=${quote(parent)};`;
await race('session revocation wins',revoke,publish.sql,'42501');
run(`UPDATE private.admin_session SET revoked_at=NULL WHERE id=${quote(parent)};`);
const disable = `UPDATE private.admin_account SET enabled=false,disabled_at=clock_timestamp() WHERE id=${quote(owner)};`;
await race('owner disablement wins',disable,publish.sql,'42501');
run(`UPDATE private.admin_account SET enabled=true,disabled_at=NULL WHERE id=${quote(owner)};`);
await race('authorized publish commits before revocation',publish.sql,revoke,null);
assert.equal(run('SELECT generation FROM private.publication_control WHERE id;'),'6');
assert.equal(run(`SELECT count(*) FROM private.audit_event WHERE operation_id=${quote(publish.operation)};`),'1');
console.log('PASS final generation and exactly one success audit');
