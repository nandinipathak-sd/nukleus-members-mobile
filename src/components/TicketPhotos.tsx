import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Image, Pressable, Text, View } from 'react-native';
import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export type PreparedPhoto = {uri:string; data:string};
export function PhotoThumbnail({photo,index,pending}:{photo:PreparedPhoto;index:number;pending:boolean}){
  return <View style={{width:95,height:80,borderRadius:8,overflow:'hidden'}}>
    <Image accessibilityLabel={'Selected photo '+(index+1)} source={{uri:photo.uri}} style={StyleSheet.absoluteFill}/>
    {pending && <View style={[StyleSheet.absoluteFill,{alignItems:'center',justifyContent:'center',backgroundColor:'#14263d99'}]}>
      <ActivityIndicator accessibilityLabel="Sending photo" color="#fff"/></View>}
  </View>;
}
export function TicketPhotos({photos,change,busy,setBusy,disabled}:{
  photos:PreparedPhoto[];change:(photos:PreparedPhoto[])=>void;busy:boolean;setBusy:(busy:boolean)=>void;disabled:boolean
}){
  const [enabled,setEnabled]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  async function pick(camera:boolean){
    if(lock.current || disabled)return;
    lock.current=true;setBusy(true);setError('');
    try{
      if(camera && !(await Picker.requestCameraPermissionsAsync()).granted)throw new Error('Allow camera access or choose a photo from your gallery.');
      const result=camera?await Picker.launchCameraAsync({mediaTypes:['images']}):
        await Picker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:photos.length===0,selectionLimit:2-photos.length});
      if(result.canceled)return;
      if(result.assets.length+photos.length>2)throw new Error('Choose up to 2 photos.');
      const next=[...photos];
      for(const asset of result.assets){
        const context=ImageManipulator.manipulate(asset.uri);
        try{
          if(Math.max(asset.width,asset.height)>1600)context.resize(asset.width>=asset.height?{width:1600}:{height:1600});
          const image=await context.renderAsync();
          try{
            const photo=await image.saveAsync({format:SaveFormat.JPEG,compress:0.8,base64:true});
            if(!photo.base64 || photo.base64.length>Math.ceil(5*1024*1024/3)*4)throw new Error('Could not prepare a photo under 5 MB.');
            next.push({uri:photo.uri,data:photo.base64});
          }finally{image.release();}
        }finally{context.release();}
      }
      change(next);
    }catch(err){setError(err instanceof Error?err.message:'Could not read the photo.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <View style={{gap:8}}>
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked:enabled}} disabled={disabled||busy} onPress={()=>{setEnabled(!enabled);change([]);setError('');}}>
      <Text style={{color:'#183449',fontWeight:'600'}}>{enabled?'☑':'☐'} Add a photo of the problem (optional)</Text>
    </Pressable>
    {enabled && <>{photos.length<2 && <><Text>Take or choose a photo</Text><View style={{flexDirection:'row',gap:16}}>
      {['Camera','Gallery'].map((label,i)=><Pressable key={label} accessibilityRole="button" disabled={busy||disabled} onPress={()=>void pick(i===0)} style={{padding:10,backgroundColor:'#E6F4F8',borderRadius:8}}><Text>{label}</Text></Pressable>)}
    </View></>}
    <View style={{flexDirection:'row',gap:10}}>{photos.map((photo,i)=><View key={photo.uri}>
      <PhotoThumbnail photo={photo} index={i} pending={disabled}/>
      {!disabled && <Pressable accessibilityRole="button" accessibilityLabel={'Remove photo '+(i+1)} disabled={disabled||busy} onPress={()=>change(photos.filter((_,j)=>j!==i))} style={{position:'absolute',right:0,backgroundColor:'white',padding:4,borderRadius:10}}><Text>✕</Text></Pressable>}
    </View>)}</View>{busy && <Text>Preparing photos…</Text>}{!!error && <Text accessibilityRole="alert">{error}</Text>}</>}
  </View>;
}
