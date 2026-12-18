import {createHmac} from 'node:crypto'

const fields=['leaseId','host','run','candidate','socket']

export function workLeaseProof(marker,identity){
  if(!marker.leaseId||!Number.isSafeInteger(identity.revision)||identity.revision<0||
     fields.some(key=>marker[key]!==identity[key]))return null
  return role=>createHmac('sha256',marker.owner).update(JSON.stringify(
    ['work-lease-v1',role,identity.challenge,...fields.map(key=>marker[key]),identity.revision]
  )).digest('hex')
}
