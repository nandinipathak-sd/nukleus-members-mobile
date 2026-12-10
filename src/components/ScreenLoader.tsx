import {createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';
import {BrandLoader} from './Brand';

// Screen content sits inside a scroll view between the header and tabs. Draw blocking-read
// indicators at the app root so scrolling and the navigation bars cannot move the logo.
type Register = (label: string) => () => void;
const LoaderContext = createContext<Register | null>(null);

export function CenteredLoader({label}: {label: string}) {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill,styles.overlay]}>
    <BrandLoader accessibilityLabel={label} size={56}/>
  </View>;
}

export function ScreenLoaderHost({children}: {children: ReactNode}) {
  const [waiting,setWaiting]=useState<{label:string}[]>([]);
  const register=useCallback<Register>(label => {
    const request={label};
    setWaiting(previous=>[...previous,request]);
    return ()=>setWaiting(previous=>previous.filter(item=>item!==request));
  },[]);
  return <LoaderContext.Provider value={register}>
    <View style={styles.host}>{children}{waiting.length>0 && <CenteredLoader label={waiting[waiting.length-1].label}/>}</View>
  </LoaderContext.Provider>;
}

export function ScreenLoader({label}: {label:string}) {
  const register=useContext(LoaderContext);
  useLayoutEffect(()=>register?.(label),[label,register]);
  return null;
}

const styles=StyleSheet.create({
  host:{flex:1},overlay:{alignItems:'center',justifyContent:'center'},
});
