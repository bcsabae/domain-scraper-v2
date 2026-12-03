select plan(12);

select tests.create_user('owner@example.test') as owner_id \gset
select tests.create_workspace('Pack', :'owner_id') as workspace_id \gset

