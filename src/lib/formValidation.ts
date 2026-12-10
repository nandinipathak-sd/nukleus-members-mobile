export const validEmail = (value:string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
export const validPhone = (value:string) => /^\+?\d{7,15}$/.test(value.replace(/[\s()-]/g,''));
export const validGstin = (value:string) => /^\d{2}[A-Z0-9]{13}$/.test(value.trim());

export const emptyGuest = {person:'',phone:'',email:'',nationality:'Indian',idType:'PAN',idRef:'',dob:'',visa:''};
export type Guest = typeof emptyGuest;

export function guestErrors(guest:Guest,today:string) {
  const errors:Partial<Record<keyof Guest,string>>={};
  if(!guest.person.trim())errors.person='Enter the full name as printed on the ID.';
  if(!validPhone(guest.phone))errors.phone='Enter a valid mobile number, including the country code for international numbers.';
  if(guest.idType==='Aadhaar (DigiLocker)' && guest.nationality==='Indian')return errors;
  if(!validEmail(guest.email))errors.email='Enter a valid email address.';
  const ref=guest.idRef.trim();
  if(!ref)errors.idRef='Enter the document number.';
  else if(guest.idType==='PAN' && !/^[a-z]{5}\d{4}[a-z]$/i.test(ref))errors.idRef='Use the PAN format ABCDE1234F.';
  else if(guest.idType==='Passport' && guest.nationality==='Indian' && !/^[a-z]\d{7}$/i.test(ref))errors.idRef='Use one letter followed by seven digits.';
  else if(guest.nationality==='Indian' && ['Driving Licence','Voter ID'].includes(guest.idType) &&
    (!/^[a-z\d /-]+$/i.test(ref) || !/[a-z]/i.test(ref) || !/\d/.test(ref)))errors.idRef='Enter the letters and numbers as printed on your document.';
  const birth=new Date(guest.dob+'T12:00:00Z');
  if(!Number.isFinite(birth.getTime()) || birth.toISOString().slice(0,10)!==guest.dob || guest.dob>today)errors.dob='Choose a valid date of birth on or before today.';
  if(guest.nationality==='Foreign' && !guest.visa.trim())errors.visa='Enter the visa reference.';
  return errors;
}
