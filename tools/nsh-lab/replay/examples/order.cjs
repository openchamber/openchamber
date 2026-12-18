'use strict';
// Standalone lab scenario. It goes through the registered product routes, not
// the queue runtime's internal methods. No generated IDs are hard-coded.
module.exports={
  name:'queue-order',
  async run({request,queuePath,directory,config,broadcasts,expect}){
    const ids=[];
    for(const content of ['first','second']){
      const response=await request('POST',queuePath+'/items',{directory,item:{content,sendConfig:config}});
      expect('enqueue-'+content,response.status,200);
      ids.push(response.body.itemId);
    }
    const contents=session=>session?.items?.map(item=>item.content);
    const result=await request('PUT',queuePath+'/order',{itemIds:[ids[1],ids[0]]});
    expect('order-status',result.status,200);
    expect('order-response',contents(result.body.session),['second','first']);
    expect('order-revision',result.body.revision,3);
    expect('order-broadcast',contents(broadcasts.at(-1)?.properties.session),['second','first']);
    const duplicate=await request('PUT',queuePath+'/order',{itemIds:[ids[0],ids[0]]});
    expect('duplicate-status',duplicate.status,400);
    const saved=await request('GET','/api/message-queue');
    expect('stored-order',contents(saved.body.sessions?.[0]),['second','first']);
    expect('no-extra-write',saved.body.revision,3);
    expect('no-extra-event',broadcasts.length,3);
  }
};
