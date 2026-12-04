import { useCallback, useEffect, useState } from 'react'
import LoginExperience, { type CampusRole, type EntryPortal, type ThemeMode } from './LoginExperience'
import TeacherWorkspacePreview from './TeacherWorkspacePreview'
import StudentWorkspace from './StudentWorkspace'
import ParentWorkspace from './ParentWorkspace'
import ManagementWorkspace from './ManagementWorkspace'
import RequiredPasswordChange from './RequiredPasswordChange'
import { fetchDeduplicated, invalidateCachedGetRequests } from './apiClient'

type LoginResponse = { accessToken: string }
type AccountProfile = {
  userAccountId: number
  publicId?: string
  username: string
  role: 'SUPERADMIN' | 'SCHOOL_ADMIN' | 'SCHOOL_VICE_ADMIN' | 'TEACHER' | 'PARENT' | 'STUDENT'
  firstName: string
  lastName: string
  email?: string | null
  emailVerified?: boolean
  phoneNumber?: string | null
  schoolName?: string | null
  mustChangePassword?: boolean
}
type EntryRoute = { portal: EntryPortal | null; role: CampusRole | null }
type EntryHistoryState = { classBridgeEntryDepth?: number }
type TeacherSession = { accessToken: string; profile: AccountProfile }
type MemberSession = { accessToken: string; profile: Omit<AccountProfile, 'role'> & { role: 'PARENT' | 'STUDENT' } }
type ManagementRole = 'SUPERADMIN' | 'SCHOOL_ADMIN' | 'SCHOOL_VICE_ADMIN'
type ManagementSession = { accessToken: string; profile: Omit<AccountProfile, 'role'> & { role: ManagementRole } }

const TOKEN_KEY = 'classbridge.accessToken'
const THEME_KEY = 'classbridge.theme'

function readEntryRoute(): EntryRoute {
  const route = window.location.hash.replace(/^#\/?/, '').toLowerCase()
  if (route === 'management') return { portal: 'management', role: null }
  if (route === 'campus') return { portal: 'campus', role: null }
  if (route === 'teacher-preview') return { portal: 'campus', role: 'TEACHER' }
  if (route === 'student-preview') return { portal: 'campus', role: 'STUDENT' }
  const campusRole = route.match(/^campus\/(parent|student|teacher)(?:\/.*)?$/)?.[1]
  if (campusRole) return { portal: 'campus', role: campusRole.toUpperCase() as CampusRole }
  return { portal: null, role: null }
}

function entryHash(route: EntryRoute) {
  if (!route.portal) return '#home'
  if (route.portal === 'management') return '#management'
  return route.role ? '#campus/' + route.role.toLowerCase() : '#campus'
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light')
  const [entryRoute, setEntryRoute] = useState<EntryRoute>(readEntryRoute)
  const [authStage, setAuthStage] = useState<'checking' | 'anonymous' | 'teacher' | 'member' | 'management'>(() => sessionStorage.getItem(TOKEN_KEY) ? 'checking' : 'anonymous')
  const [teacherSession, setTeacherSession] = useState<TeacherSession | null>(null)
  const [memberSession, setMemberSession] = useState<MemberSession | null>(null)
  const [managementSession, setManagementSession] = useState<ManagementSession | null>(null)
  const [requiredPasswordChange, setRequiredPasswordChange] = useState<{ token: string; username: string; firstName: string; role: AccountProfile['role'] } | null>(null)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [sessionMessage, setSessionMessage] = useState('')
  const { portal, role: selectedRole } = entryRoute

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    const token = sessionStorage.getItem(TOKEN_KEY)
    if (!token) return
    let active = true
    fetchDeduplicated('/api/auth/user', { headers: { Authorization: 'Bearer ' + token } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Session could not be restored.')
        return await response.json() as AccountProfile
      })
      .then((profile) => {
        if (!active) return
        if (profile.mustChangePassword) {
          setRequiredPasswordChange({ token, username: profile.username, firstName: profile.firstName, role: profile.role })
          return
        }
        if (profile.role === 'TEACHER') {
          setTeacherSession({ accessToken: token, profile })
          setAuthStage('teacher')
        } else if (profile.role === 'PARENT' || profile.role === 'STUDENT') {
          setMemberSession({ accessToken: token, profile: { ...profile, role: profile.role } })
          setAuthStage('member')
        } else if (profile.role === 'SUPERADMIN' || profile.role === 'SCHOOL_ADMIN' || profile.role === 'SCHOOL_VICE_ADMIN') {
          setManagementSession({ accessToken: token, profile: { ...profile, role: profile.role } })
          setAuthStage('management')
        } else {
          setAuthStage('anonymous')
        }
      })
      .catch(() => {
        if (!active) return
        sessionStorage.removeItem(TOKEN_KEY)
        setAuthStage('anonymous')
        setSessionMessage('Your session expired. Please sign in again to continue.')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const currentState = window.history.state as EntryHistoryState | null
    if (!Number.isInteger(currentState?.classBridgeEntryDepth)) {
      window.history.replaceState({ classBridgeEntryDepth: 0 }, '', window.location.href)
    }
    const syncRoute = () => {
      setEntryRoute(readEntryRoute())
      setLoginError('')
      setSessionMessage('')
    }
    window.addEventListener('popstate', syncRoute)
    window.addEventListener('hashchange', syncRoute)
    return () => {
      window.removeEventListener('popstate', syncRoute)
      window.removeEventListener('hashchange', syncRoute)
    }
  }, [])

  function navigateEntry(nextRoute: EntryRoute) {
    if (window.location.hash === entryHash(nextRoute)) return
    const currentState = window.history.state as EntryHistoryState | null
    const depth = typeof currentState?.classBridgeEntryDepth === 'number' && Number.isInteger(currentState.classBridgeEntryDepth)
      ? currentState.classBridgeEntryDepth
      : 0
    window.history.pushState({ classBridgeEntryDepth: depth + 1 }, '', entryHash(nextRoute))
    setEntryRoute(nextRoute)
    setLoginError('')
    setSessionMessage('')
  }

  function goBackEntry() {
    const currentState = window.history.state as EntryHistoryState | null
    if (Number.isInteger(currentState?.classBridgeEntryDepth) && currentState!.classBridgeEntryDepth! > 0) {
      window.history.back()
      return
    }
    const fallbackRoute: EntryRoute = selectedRole
      ? { portal: 'campus', role: null }
      : { portal: null, role: null }
    window.history.replaceState({ classBridgeEntryDepth: 0 }, '', entryHash(fallbackRoute))
    setEntryRoute(fallbackRoute)
    setLoginError('')
    setSessionMessage('')
  }

  const endTeacherSession = useCallback((message?: string) => {
    const token = sessionStorage.getItem(TOKEN_KEY)
    if (token) invalidateCachedGetRequests('Bearer ' + token)
    sessionStorage.removeItem(TOKEN_KEY)
    setTeacherSession(null)
    setAuthStage('anonymous')
    setEntryRoute({ portal: 'campus', role: 'TEACHER' })
    window.history.replaceState({ classBridgeEntryDepth: 0 }, '', '#campus/teacher')
    setLoginError('')
    setSessionMessage(message ?? '')
  }, [])

  const endMemberSession = useCallback((message?: string) => {
    const role = memberSession?.profile.role ?? selectedRole ?? 'STUDENT'
    const token = sessionStorage.getItem(TOKEN_KEY)
    if (token) invalidateCachedGetRequests('Bearer ' + token)
    sessionStorage.removeItem(TOKEN_KEY)
    setMemberSession(null)
    setAuthStage('anonymous')
    setEntryRoute({ portal: 'campus', role })
    window.history.replaceState({ classBridgeEntryDepth: 0 }, '', entryHash({ portal: 'campus', role }))
    setLoginError('')
    setSessionMessage(message ?? '')
  }, [memberSession, selectedRole])

  const endManagementSession = useCallback((message?: string) => {
    const token = sessionStorage.getItem(TOKEN_KEY)
    if (token) invalidateCachedGetRequests('Bearer ' + token)
    sessionStorage.removeItem(TOKEN_KEY)
    setManagementSession(null)
    setAuthStage('anonymous')
    setEntryRoute({ portal: 'management', role: null })
    window.history.replaceState({ classBridgeEntryDepth: 0 }, '', '#management')
    setLoginError('')
    setSessionMessage(message ?? '')
  }, [])

  async function handleSignIn(username: string, password: string) {
    setLoginError('')
    setSessionMessage('')
    setIsSigningIn(true)
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      if (!response.ok) {
        setLoginError('Incorrect username or password. Check your details and try again.')
        return
      }
      const login = await response.json() as LoginResponse
      if (!login.accessToken) {
        setLoginError('ClassBridge could not start your session. Please try again.')
        return
      }
      const profileResponse = await fetchDeduplicated('/api/auth/user', {
        headers: { Authorization: 'Bearer ' + login.accessToken },
      })
      if (!profileResponse.ok) {
        setLoginError('ClassBridge could not verify this account. Please sign in again.')
        return
      }
      const profile = await profileResponse.json() as AccountProfile
      const isManagementRole = ['SUPERADMIN', 'SCHOOL_ADMIN', 'SCHOOL_VICE_ADMIN'].includes(profile.role)
      const matchesPortal = portal === 'management'
        ? isManagementRole
        : profile.role === selectedRole
      if (!matchesPortal) {
        setLoginError('This account does not belong to the selected portal. Choose the correct portal and try again.')
        return
      }
      sessionStorage.setItem(TOKEN_KEY, login.accessToken)
      if (profile.mustChangePassword) {
        setRequiredPasswordChange({ token: login.accessToken, username: profile.username, firstName: profile.firstName, role: profile.role })
        return
      }
      if (profile.role === 'TEACHER') {
        setTeacherSession({ accessToken: login.accessToken, profile })
        setAuthStage('teacher')
      } else if (profile.role === 'PARENT' || profile.role === 'STUDENT') {
        setMemberSession({ accessToken: login.accessToken, profile: { ...profile, role: profile.role } })
        setAuthStage('member')
      } else if (profile.role === 'SUPERADMIN' || profile.role === 'SCHOOL_ADMIN' || profile.role === 'SCHOOL_VICE_ADMIN') {
        setManagementSession({ accessToken: login.accessToken, profile: { ...profile, role: profile.role } })
        setAuthStage('management')
      } else {
        setSessionMessage('Sign-in successful. Your ClassBridge workspace is the next step.')
      }
    } catch {
      setLoginError('Could not connect to ClassBridge. Check that the server is running and try again.')
    } finally {
      setIsSigningIn(false)
    }
  }

  if (requiredPasswordChange) {
    return <RequiredPasswordChange
      theme={theme}
      token={requiredPasswordChange.token}
      username={requiredPasswordChange.username}
      firstName={requiredPasswordChange.firstName}
      role={requiredPasswordChange.role}
      onComplete={() => {
        invalidateCachedGetRequests('Bearer ' + requiredPasswordChange.token)
        sessionStorage.removeItem(TOKEN_KEY)
        setRequiredPasswordChange(null)
        setAuthStage('anonymous')
        const managementRole = ['SUPERADMIN', 'SCHOOL_ADMIN', 'SCHOOL_VICE_ADMIN'].includes(requiredPasswordChange.role)
        const nextRoute: EntryRoute = managementRole
          ? { portal: 'management', role: null }
          : { portal: 'campus', role: requiredPasswordChange.role as CampusRole }
        setEntryRoute(nextRoute)
        window.history.replaceState({ classBridgeEntryDepth: 0 }, '', entryHash(nextRoute))
        setSessionMessage('')
        setLoginError('')
      }}
    />
  }

  if (authStage === 'checking') {
    return <main className="teacher-session-loading" aria-live="polite">Opening your ClassBridge workspace…</main>
  }

  if (authStage === 'management' && managementSession) {
    return (
      <ManagementWorkspace
        theme={theme}
        token={managementSession.accessToken}
        profile={managementSession.profile}
        onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
        onSignOut={() => endManagementSession()}
        onSessionExpired={endManagementSession}
      />
    )
  }

  if (authStage === 'teacher' && teacherSession) {
    return (
      <TeacherWorkspacePreview
        theme={theme}
        token={teacherSession.accessToken}
        profile={teacherSession.profile}
        onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
        onSignOut={() => endTeacherSession()}
        onSessionExpired={endTeacherSession}
      />
    )
  }

  if (authStage === 'member' && memberSession) {
    if (memberSession.profile.role === 'STUDENT') {
      return (
        <StudentWorkspace
          theme={theme}
          token={memberSession.accessToken}
          profile={memberSession.profile}
          onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
          onSignOut={() => endMemberSession()}
          onSessionExpired={endMemberSession}
        />
      )
    }
    return (
      <ParentWorkspace
        theme={theme}
        token={memberSession.accessToken}
        profile={{ ...memberSession.profile, role: 'PARENT' }}
        onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
        onSignOut={() => endMemberSession()}
        onSessionExpired={endMemberSession}
      />
    )
  }

  return (
    <LoginExperience
      portal={portal}
      selectedRole={selectedRole}
      theme={theme}
      isSigningIn={isSigningIn}
      loginError={loginError}
      sessionMessage={sessionMessage}
      onChoosePortal={(nextPortal) => navigateEntry({ portal: nextPortal, role: null })}
      onChooseRole={(nextRole) => navigateEntry({ portal: 'campus', role: nextRole })}
      onBack={goBackEntry}
      onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
      onSignIn={handleSignIn}
    />
  )
}
