// Database invariant races only. Synthetic fixtures, no Storage calls.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';

const executable = 'C:/Program Files/PostgreSQL/17/bin/psql.exe';
const connection = 'host=127.0.0.1 port=56485 dbname=portfolio_05r_test user=portfolio_test connect_timeout=4';
const args = ['-X','-w','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'];
const sql = statement => {
    const result = spawnSync(executable,[...args,'-d',connection],{
        input:statement,encoding:'utf8',windowsHide:true,
    });
    assert.equal(result.status,0,result.error ?? result.stderr);
    return result.stdout.trim();
};

function run(statement,name,ready) {
    return new Promise((resolve,reject) => {
        const process = spawn(executable,[...args,'-d',connection+' application_name='+name],{windowsHide:true});
        let output = '';
        let error = '';
        process.stdout.setEncoding('utf8').on('data', chunk => {
            output += chunk;
            if (ready && output.includes('lock-ready')) {
                const callback = ready;
                ready = null;
                callback();
            }
        });
        process.stderr.setEncoding('utf8').on('data', chunk => {error += chunk;});
        process.stdin.on('error', () => {});
        process.on('error',reject);
        process.on('close', code => resolve({code,error}));
        process.stdin.end(statement);
    });
}

async function race(label, first, second, expected) {
    let contender;
    const prefix = "SET statement_timeout='12s'; SET SESSION AUTHORIZATION portfolio_storage_fixture;";
    const leader = await run(`${prefix}
BEGIN;
${first}
RESET SESSION AUTHORIZATION;
SELECT 'lock-ready';
DO $wait$
DECLARE limit_at timestamptz := clock_timestamp()+interval '8 seconds';
BEGIN
    LOOP
        PERFORM pg_stat_clear_snapshot();
        EXIT WHEN EXISTS (SELECT FROM pg_stat_activity WHERE application_name='storage_waiter' AND wait_event_type='Lock');
        IF clock_timestamp()>=limit_at THEN RAISE EXCEPTION 'No PostgreSQL lock wait observed'; END IF;
        PERFORM pg_sleep(0.05);
    END LOOP;
END
$wait$;
COMMIT;`, 'storage_leader', () => {
        contender = run(prefix+second,'storage_waiter');
    });
    assert.equal(leader.code,0,leader.error);
    assert.ok(contender);
    const result = await contender;
    assert.notEqual(result.code,0,label);
    assert.match(result.error,new RegExp('\\b'+expected+'\\b'));
    console.log('PASS observed lock wait: '+label+' ('+expected+')');
}

const id = number => "'00000000-0000-0000-0000-" + String(number).padStart(12,'0') + "'";
const owner=id(11), entity=id(21), revision=id(31), ready=id(41), deleting=id(42), verifying=id(43);
const final = target => `UPDATE cms.media_asset SET state='ready', mime_type='image/png', byte_size=1,
    width=1, height=1, sha256=sha256('fixture'::bytea), verified_at=now(),
    final_object_confirmed_at=now() WHERE id=${target};`;
const attach = target => `INSERT INTO cms.revision_media(revision_id,asset_id,media_role)
    VALUES(${revision},${target},'profile_photo');`;
const deleteIntent = target => `UPDATE cms.media_asset SET state='deleting' WHERE id=${target};`;

sql(`DO $guard$
BEGIN
    IF current_database()<>'portfolio_05r_test' OR session_user<>'portfolio_test'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR EXISTS (SELECT FROM auth.users) THEN RAISE EXCEPTION 'Expected empty disposable cluster'; END IF;
END
$guard$;
CREATE ROLE portfolio_storage_fixture NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA cms TO portfolio_storage_fixture;
GRANT SELECT,UPDATE ON cms.revision,cms.media_asset TO portfolio_storage_fixture;
GRANT SELECT ON cms.entity TO portfolio_storage_fixture;
GRANT INSERT ON cms.revision_media TO portfolio_storage_fixture;
GRANT EXECUTE ON FUNCTION cms.storage_bilingual_text(jsonb) TO portfolio_storage_fixture;
INSERT INTO auth.users VALUES (${id(1)});
INSERT INTO private.admin_account(id,auth_user_id,username_norm) VALUES(${owner},${id(1)},'fixture');
BEGIN;
INSERT INTO cms.entity(id,kind) VALUES(${entity},'profile');
INSERT INTO cms.revision(id,entity_id,version,state,schema_version,payload,actor_id)
    VALUES(${revision},${entity},1,'draft',1,'{"shared":{},"en":{},"id":{}}',${owner});
INSERT INTO cms.publication_state(entity_id,draft_revision_id) VALUES(${entity},${revision});
COMMIT;
INSERT INTO cms.media_asset(id,kind,original_filename,declared_mime_type,declared_byte_size,created_by,updated_by,intent_expires_at)
    SELECT id,'image','fixture','image/png',1,${owner},${owner},now()+interval '1 hour'
    FROM (VALUES (${ready}::uuid),(${deleting}::uuid),(${verifying}::uuid)) v(id);
UPDATE cms.media_asset SET state='verifying',upload_received_at=now();
${final(ready)}
${final(deleting)}`);

await race('duplicate finalization cannot replace verified metadata',final(verifying),
    final(verifying).replace("sha256('fixture'", "sha256('different'"),'23514');
await race('deletion before new attachment',deleteIntent(deleting),attach(deleting),'23503');
await race('attachment before deletion',attach(ready),deleteIntent(ready),'23503');
assert.equal(sql("SELECT count(*) FROM cms.revision_media;"),'1');
console.log('PASS final reference count');
