import { useState } from 'react';
import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { Pressable, StyleSheet, Text, View } from 'react-native';

function readPayee(text: string) {
  try {
    const uri = new URL(text);
    const addresses = uri.searchParams.getAll('pa');
    if (uri.protocol !== 'upi:' || uri.host.toLowerCase() !== 'pay' || uri.username || uri.password ||
        (uri.pathname && uri.pathname !== '/') || uri.hash || addresses.length !== 1 ||
        !/^[a-z\d][a-z\d._-]{0,255}@[a-z\d][a-z\d.-]{0,63}$/i.test(addresses[0])) return;
    const name = uri.searchParams.get('pn')?.trim();
    return { address: addresses[0], name: name && name.length <= 140 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : '' };
  } catch { return; }
}
export default function ReceptionQr({onSticker}:{onSticker?:(code:string)=>void}={}) {
  const [open,setOpen] = useState(false);
  const [permission,ask] = useCameraPermissions();
  const [data,setData] = useState<ReturnType<typeof readPayee>>();
  const [message,setMessage] = useState('');
  const [picking,setPicking] = useState(false);
  function scan(raw:string) {
    if(onSticker){
      const code=raw.trim().match(/^(?:https?:\/\/[^/]+\/(?:[^?#]*\/)?places\/)?([\w-][\w.-]{0,127})\/?$/)?.[1];
      if(code){onSticker(code);setOpen(false);}else setMessage('Enter the place code printed on the sticker.');
      return;
    }
    const payee=readPayee(raw);
    setData(payee); setMessage(payee?'':'This QR does not contain a supported UPI address.');
  }
  async function photo() {
    setPicking(true);
    try {
      const result=await launchImageLibraryAsync({mediaTypes:['images']});
      if(result.canceled)return;
      const codes=await scanFromURLAsync(result.assets[0].uri,['qr']);
      if(codes.length===1)scan(codes[0].data);
      else {setData(undefined);setMessage('Choose a clear photo containing one QR code.');}
    } catch {setMessage('Could not read that photo. Try another image.');}
    finally {setPicking(false);}
  }
  return <View style={{gap:10}}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:open}} onPress={()=>{setOpen(!open);setData(undefined);setMessage('');}} style={s.button}>
      <Text style={s.label}>{open?'Close scanner':onSticker?'Scan place sticker':'Scan reception QR'}</Text></Pressable>
    {open && <View style={s.panel}>
      <Text>{onSticker?'Scan the sticker at the room or desk.':'Scan the printed QR at reception to see its UPI details.'}</Text>
      {data ? <><Text style={s.label}>{data.name || 'UPI payee'}</Text><Text selectable>{data.address}</Text></> :
        !message && permission?.granted && !picking ? <CameraView style={{height:190}} facing="back" barcodeScannerSettings={{barcodeTypes:['qr']}}
          onBarcodeScanned={e=>scan(e.data)} onMountError={()=>setMessage('Camera unavailable. Choose a QR photo.')}/> :
        !permission?.granted && !message && <Pressable style={s.button} accessibilityRole="button" onPress={async()=>{try{if(!(await ask()).granted)setMessage('Camera access is off. Choose a QR photo instead.');}catch{setMessage('Camera unavailable. Choose a QR photo.');}}}>
          <Text style={s.label}>Allow camera</Text></Pressable>}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {(data || message) && <Pressable accessibilityRole="button" style={s.button} onPress={()=>{setData(undefined);setMessage('');}}><Text style={s.label}>Scan again</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={picking} style={s.button} onPress={()=>void photo()}><Text style={s.label}>{picking?'Reading photo…':'Choose QR photo'}</Text></Pressable>
      {!onSticker && <Text style={s.note}>Pay with Razorpay to confirm this booking. If you already paid at reception, show your transaction reference to staff.</Text>}
    </View>}
  </View>;
}
const s=StyleSheet.create({button:{minHeight:44,borderWidth:1,borderColor:'#CFDFEB',borderRadius:12,backgroundColor:'white',alignItems:'center',justifyContent:'center'},
  label:{color:'#12344B',fontWeight:'700'},panel:{padding:14,gap:12,backgroundColor:'#F5F9FC',borderRadius:14},note:{color:'#4E6578',lineHeight:19}});
