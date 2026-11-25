import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute=promisify(execFile);
const validPid=pid=>Number.isSafeInteger(Number(pid))&&Number(pid)>0;
const validPort=port=>Number.isInteger(Number(port))&&Number(port)>0&&Number(port)<=65535;

function netstatPath(){
 return path.join(process.env.SystemRoot||'C:\\Windows','System32','netstat.exe');
}

async function tcpRows(){
 const {stdout}=await execute(netstatPath(),['-ano','-p','tcp'],{windowsHide:true,timeout:2000,maxBuffer:4*1024*1024});
 return stdout.split(/\r?\n/).map(line=>line.trim().match(/^TCP\s+(\S+)\s+(\S+)\s+(LISTENING|ESTABLISHED)\s+(\d+)$/i)).filter(Boolean);
}

function endpoint(address,port){
 const value=String(address||'').replace(/^\[|\]$/g,'');
 return value.includes(':')?'['+value+']:'+Number(port):value+':'+Number(port);
}

export async function tcpListenerOwnedBy(pid,port=11434){
 if(process.platform!=='win32'||!validPid(pid)||!validPort(port))return false;
 try{
  return (await tcpRows()).some(row=>row[3].toUpperCase()==='LISTENING'&&Number(row[4])===Number(pid)&&
   ['127.0.0.1:'+Number(port),'[::1]:'+Number(port)].includes(row[1]));
 }catch{return false;}
}

/**
 * Verify the server-side row for an already-connected IPv4 loopback socket.
 * The caller must pass the exact four-tuple from the connected net.Socket.
 */
export async function tcpConnectionOwnedBy(pid,{localAddress='127.0.0.1',localPort,remoteAddress='127.0.0.1',remotePort}={}){
 if(process.platform!=='win32'||!validPid(pid)||!validPort(localPort)||!validPort(remotePort)||
  !['127.0.0.1','::1'].includes(localAddress)||!['127.0.0.1','::1'].includes(remoteAddress))return false;
 const wantedLocal=endpoint(localAddress,localPort),wantedRemote=endpoint(remoteAddress,remotePort);
 try{
  return (await tcpRows()).some(row=>row[3].toUpperCase()==='ESTABLISHED'&&Number(row[4])===Number(pid)&&row[1]===wantedLocal&&row[2]===wantedRemote);
 }catch{return false;}
}
